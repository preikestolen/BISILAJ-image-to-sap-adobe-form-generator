import { GoogleGenAI, Type, ThinkingLevel } from "@google/genai";
import { FormField, BindingInfo } from "../types";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });

const replaceTurkishChars = (str: string) => {
  if (!str) return '';
  return str
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'I')
    .replace(/ç/g, 'c')
    .replace(/Ç/g, 'C')
    .replace(/ş/g, 's')
    .replace(/Ş/g, 'S')
    .replace(/ö/g, 'o')
    .replace(/Ö/g, 'O')
    .replace(/ğ/g, 'g')
    .replace(/Ğ/g, 'G')
    .replace(/ü/g, 'u')
    .replace(/Ü/g, 'U');
};

export function parseAdtFields(adtText?: string): string[] {
  if (!adtText) return [];
  const fields: string[] = [];
  const lines = adtText.split('\n');
  
  let insideStructure = false;
  let hasStructureMarkers = adtText.includes('{') || /BEGIN\s+OF/i.test(adtText);
  
  if (!hasStructureMarkers) {
    // If no structure markers, just treat each non-empty line as a field, or split by comma
    const tokens = adtText.split(/[\n,;]/).map(t => t.trim()).filter(Boolean);
    for (const token of tokens) {
      // If it looks like "fieldname type something", just take the first word
      const fieldName = token.split(/\s+/)[0].trim();
      if (fieldName && !fieldName.startsWith('@') && !fieldName.startsWith('//') && !fieldName.startsWith('"')) {
        fields.push(fieldName.toUpperCase());
      }
    }
    return fields;
  }

  for (let line of lines) {
    line = line.trim();
    if (!line || line.startsWith('*') || line.startsWith('"') || line.startsWith('//')) continue;

    if (line.includes('{') || /BEGIN\s+OF/i.test(line)) {
      insideStructure = true;
      continue;
    }
    if (line.includes('}') || /END\s+OF/i.test(line)) {
      insideStructure = false;
      continue;
    }
    
    if (insideStructure) {
      // Handle "fieldname : type" (CDS)
      if (line.includes(':')) {
        const fieldName = line.split(':')[0].trim();
        if (fieldName && !fieldName.startsWith('@')) {
          fields.push(fieldName.toUpperCase());
        }
      } 
      // Handle "fieldname TYPE type" or "fieldname data" (ABAP)
      else {
        // Remove trailing commas or periods
        line = line.replace(/[,.]$/, '').trim();
        const parts = line.split(/\s+/);
        const fieldName = parts[0];
        if (fieldName && !fieldName.startsWith('@') && fieldName.toUpperCase() !== 'INCLUDE') {
          // Remove any inline comments
          const cleanName = fieldName.split('"')[0].split('//')[0].trim();
          if (cleanName) {
            fields.push(cleanName.toUpperCase());
          }
        }
      }
    }
  }
  return fields;
}

export function findMatchingBinding(
  field: FormField, 
  bindings: BindingInfo[],
  seenBindings?: Set<string>
): BindingInfo | undefined {
  const availableBindings = seenBindings 
    ? bindings.filter(b => !b.isTable || !seenBindings.has(b.name)) 
    : bindings;

  // First try exact matches
  let match = availableBindings.find(b => {
    if (field.type === 'table') {
      if (!b.isTable) return false;
      const adtFields = parseAdtFields(b.adtFields).map(f => f.toUpperCase());
      if (adtFields.length > 0 && field.columns && field.columns.length > 0) {
        return field.columns.some(c => adtFields.includes(c.toUpperCase()));
      }
      return false; // Don't fallback immediately
    } else {
      if (b.isTable) return false;
      const adtFields = parseAdtFields(b.adtFields).map(f => f.toUpperCase());
      return adtFields.includes(field.name.toUpperCase()) || 
             b.name.toUpperCase() === field.name.toUpperCase();
    }
  });

  if (match) return match;

  // Then try fuzzy/substring matches
  const fieldNameNorm = field.name.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const fieldLabelNorm = (field.label || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

  match = availableBindings.find(b => {
    if (field.type === 'table') {
      if (!b.isTable) return false;
      const adtFields = parseAdtFields(b.adtFields).map(f => f.toUpperCase().replace(/[^A-Z0-9]/g, ''));
      if (adtFields.length > 0 && field.columns && field.columns.length > 0) {
        return field.columns.some(c => {
          const cNorm = c.toUpperCase().replace(/[^A-Z0-9]/g, '');
          return adtFields.some(adt => adt.includes(cNorm) || cNorm.includes(adt));
        });
      }
      return false;
    } else {
      if (b.isTable) return false;
      const bNameNorm = b.name.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (bNameNorm && fieldNameNorm && (bNameNorm.includes(fieldNameNorm) || fieldNameNorm.includes(bNameNorm))) return true;

      const adtFields = parseAdtFields(b.adtFields).map(f => f.toUpperCase().replace(/[^A-Z0-9]/g, ''));
      for (const adt of adtFields) {
        if (!adt) continue;
        if (fieldNameNorm && (adt.includes(fieldNameNorm) || fieldNameNorm.includes(adt))) return true;
        if (fieldLabelNorm && (adt.includes(fieldLabelNorm) || fieldLabelNorm.includes(adt))) return true;
      }
      return false;
    }
  });

  if (match) return match;

  // Final fallback for tables: just pick the first available table binding
  if (field.type === 'table') {
    return availableBindings.find(b => b.isTable);
  }

  return undefined;
}

export async function analyzeFormScreenshot(base64Image: string): Promise<FormField[]> {
  const model = "gemini-3-flash-preview";
  
  // Extract mime-type if present
  let mimeType = "image/png";
  let base64Data = base64Image;
  
  if (base64Image.startsWith('data:')) {
    const match = base64Image.match(/^data:([^;]+);base64,(.+)$/);
    if (match) {
      mimeType = match[1];
      base64Data = match[2];
    }
  }

  const prompt = `
    Analyze this form screenshot and extract all fields, tables, barcodes, and the main title of the page if visible.
    For each field, identify its label and type (text, number, date, table, barcode, or title).
    
    CRITICAL INSTRUCTIONS:
    1. Look for 1D or 2D barcodes (like Code 128, QR codes). Barcodes usually look like a series of vertical black lines of varying widths or a square grid of dots. If you see a barcode, you MUST include it in the result with type 'barcode'.
    2. You MUST return the fields in the EXACT visual order they appear in the form. Use the 'y' and 'x' coordinates to represent their position.
    3. Pay EXTREME attention to the vertical ('y') and horizontal ('x') alignment. Fields that logically sit on the same horizontal line MUST have the EXACT SAME 'y' coordinate (force them to be equal in your output if they belong to the same row). Fields that are directly below others MUST have distinct, larger 'y' coordinates.
    4. Identify the main page title (e.g., "Masraf Listesi", "Satın Alma Formu") and extract it with type 'title'. If No title is visible, do not create one.
    5. NEVER invent unit or currency fields (like 'birim' or 'currency') or any other extra columns that do not explicitly exist as a named column header in the table grid. If the actual user data rows contain currency symbols (like TRY, USD) mixed into the amount column, DO NOT create a standalone "currency" column for it. ONLY create columns that literally exist in the physical table header row AND have a header label explicitly drawn. If there are 5 drawn header colums, the 'columns', 'columnLabels', and 'columnWidths' arrays MUST have exactly 5 elements. Do not hallucinate extra columns from row data variations.
    6. Look carefully for signature fields or areas (e.g., 'Yetkili İmzalar', 'Signature'). These MUST be extracted as fields.
    7. IMPORTANT FOR TABLES: Only classify an element as 'table' if it is a dynamic list with MULTIPLE rows of data (e.g., a list of items, materials, or line items). If a visual table grid is just used for layout to show static, single-row data (like header info, signatures, or a statically designed form section), DO NOT classify it as a 'table'. Instead, extract the individual data fields inside it as 'text', 'number', or 'date'.
    8. TEMPLATE DIGITIZATION ONLY (IGNORE FILLED DATA): The provided form might be filled with actual user data (e.g., "Mustafa Ozkaya", "31.03.2026", "6383", "9.019,00 TRY"). You MUST thoroughly IGNORE these specific inputted values across the entire form. DO NOT extract filled-in values as distinct fields, labels, or standalone components. ONLY extract the static physical form labels (e.g., "Personel Ad Soyadı", "Tarih", "Personel Numarası", "Masraf Toplamı"). Your goal is exclusively to recreate the BLANK structural layout template, not capture the filled data.
    9. DETECT BORDERS: You MUST check if a given non-table field is physically enclosed within a drawn bounding box, table-like grid cell, or has an explicit underline drawn directly underneath it on the paper. If it sits inside ANY drawn border or has an explicit physical line drawn for the input, set 'hasBorder': true. If it is just plain floating text on the page with NO physically drawn lines around or underneath it (like the top Personel header usually is), set 'hasBorder': false.
    
    If it's a table, identify ALL its column headers.
    - columns: (optional) array of ALL technical column names (e.g., BUKRS, BSTYP) if type is 'table'.
    - columnLabels: (optional) array of ALL visible explanatory column labels (e.g., 'Sirket Kodu', 'Tip') if type is 'table'.
    
    Naming Rules:
    - Barcodes MUST be named 'barcode_1', 'barcode_2', etc. based on their order in the form. Do NOT use the barcode data as the name.
    - Field names MUST be valid technical identifiers (e.g., VBELN, DELIVERY_DATE).
    - Names MUST NOT be just numbers (e.g., do not use '1000' as a name even if it's visible data).
    - If a label is not clear, suggest a generic but descriptive name (e.g., FIELD_1, TEXT_AREA_2).
    
    Return the result as a JSON array of objects with:
    - name: a technical name following the rules above.
    - label: the visible label text or a descriptive label if none is visible (for titles, this is the title text).
    - type: 'text', 'number', 'date', 'table', 'barcode', or 'title'
    - x: (number) the horizontal position of the field/table center (0-1000, where 0 is left and 1000 is right).
    - y: (number) the vertical position of the field/table center (0-1000, where 0 is top and 1000 is bottom).
    - columns: (optional) array of ALL technical column names if type is 'table'
    - columnLabels: (optional) array of ALL visible explanatory column labels if type is 'table'
    - columnWidths: (optional) array of integers representing the relative visual width of each column in the table (e.g., [10, 40, 20, 30] meaning the first column is very narrow and the second is very wide). Make sure the length of this array matches the number of columns.
    - barcodeValue: (optional) the actual data or value encoded in the barcode if visible (e.g., '1000'). This value is used to calculate the data length.
    - barcodeType: (optional) 'code128' for standard barcodes or 'qrcode' for square grid barcodes.
    - hasBorder: (boolean) true only if the field sits inside a drawn box/grid cell or has a drawn line underneath it.
  `;

  const imagePart = {
    inlineData: {
      mimeType,
      data: base64Data,
    },
  };

  const maxRetries = 3;
  let delay = 2000; // Start with 2s delay

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: { parts: [imagePart, { text: prompt }] },
        config: {
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW
          },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                label: { type: Type.STRING },
                type: { type: Type.STRING, enum: ['text', 'number', 'date', 'table', 'barcode', 'title'] },
                x: { type: Type.NUMBER },
                y: { type: Type.NUMBER },
                columns: { 
                  type: Type.ARRAY,
                  items: { type: Type.STRING }
                },
                columnLabels: { 
                  type: Type.ARRAY,
                  items: { type: Type.STRING }
                },
                barcodeValue: { type: Type.STRING },
                barcodeType: { type: Type.STRING, enum: ['code128', 'qrcode'] },
              },
              required: ["name", "label", "type", "x", "y"],
            },
          },
        },
      });

      let responseText = response.text || "[]";
      // Clean up response text if it contains markdown code blocks
      if (responseText.includes('```json')) {
        responseText = responseText.split('```json')[1].split('```')[0].trim();
      } else if (responseText.includes('```')) {
        responseText = responseText.split('```')[1].split('```')[0].trim();
      }

      const fields: FormField[] = JSON.parse(responseText);
      
      // Sort by y coordinate (then x) to ensure visual order from top to bottom, left to right
      const sortedFields = fields.sort((a, b) => {
        if (Math.abs((a.y || 0) - (b.y || 0)) < 20) {
          return (a.x || 0) - (b.x || 0);
        }
        return (a.y || 0) - (b.y || 0);
      });

      // Post-process to ensure naming rules are strictly followed
      let barcodeCount = 0;
      return sortedFields.map(f => {
        let newName = f.name || 'FIELD';
        
        if (f.type === 'barcode') {
          barcodeCount++;
          newName = `barcode_${barcodeCount}`;
        } else if (/^\d+$/.test(newName)) {
          // If name is just numbers, prefix it
          newName = `FIELD_${newName}`;
        }
        
        // Ensure it's a valid technical identifier (alphanumeric and underscores)
        newName = newName.toUpperCase().replace(/[^A-Z0-9_]/g, '_');
        
        // Remove leading/trailing underscores and multiple underscores
        newName = newName.replace(/^_+|_+$/g, '').replace(/_{2,}/g, '_');
        
        if (!newName) newName = `FIELD_${Math.floor(Math.random() * 1000)}`;
        
        return { 
          ...f, 
          name: newName,
          id: Math.random().toString(36).substr(2, 9)
        };
      });
    } catch (e: any) {
      const isRetryable = e?.status === 503 || e?.code === 503 || 
                          (e?.message && e.message.includes('high demand')) ||
                          (e?.message && e.message.includes('503'));
      
      if (isRetryable && attempt < maxRetries) {
        console.warn(`Gemini API busy (503). Retrying attempt ${attempt + 1}/${maxRetries} in ${delay}ms...`);
        await new Promise(resolve => setTimeout(resolve, delay));
        delay *= 2; // Exponential backoff
        continue;
      }
      
      console.error("Gemini API call failed after retries:", e);
      throw e;
    }
  }
  throw new Error("Failed to analyze screenshot after multiple retries due to high model demand.");
}

function generateGuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

function toBase64(str: string): string {
  try {
    return btoa(unescape(encodeURIComponent(str)));
  } catch (e) {
    return btoa(str);
  }
}

export function generateInterfaceXml(bindings: BindingInfo[]): string {
  const parameters = bindings.map(b => {
    const name = b.name.toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    const type = b.type.toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    
    return `
        <SFPIOPAR>
          <NAME>${name}</NAME>
          <TYPING>TYPE</TYPING>
          <TYPENAME>${type}</TYPENAME>
          <OPTIONAL/>
          <BYVALUE/>
          <DEFAULTVAL/>
          <STANDARD/>
          <CONSTANT/>
        </SFPIOPAR>`;
  }).join('');

  return `<?xml version="1.0" encoding="utf-8"?>
<asx:abap version="1.0" xmlns:asx="http://www.sap.com/abapxml">
  <asx:values>
    <VERSION>1</VERSION>
    <TYPE/>
    <INTERFACE href="#o584"/>
    <INTERFACET>
      <FPINTERFACET>
        <NAME/>
        <STATE/>
        <LANGUAGE>E</LANGUAGE>
        <ID/>
        <DIRTY/>
        <TEXT>Generated Interface</TEXT>
      </FPINTERFACET>
    </INTERFACET>
  </asx:values>
  <asx:heap xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:abap="http://www.sap.com/abapxml/types/built-in" xmlns:cls="http://www.sap.com/abapxml/classes/global" xmlns:dic="http://www.sap.com/abapxml/types/dictionary">
    <cls:CL_FP_INTERFACE_DATA id="o584">
      <CL_FP_INTERFACE_DATA classVersion="1">
        <CODING href="#o588"/>
        <PARAMETERS href="#o587"/>
        <GLOBAL_DEFINITIONS href="#o586"/>
        <REFERENCE_FIELDS href="#o585"/>
        <XSD_DEFINITIONS/>
      </CL_FP_INTERFACE_DATA>
    </cls:CL_FP_INTERFACE_DATA>
    <cls:CL_FP_PARAMETERS id="o587">
      <CL_FP_INTERFACE_DATA_CHANGED classVersion="1">
        <INTERFACE_DATA href="#o584"/>
      </CL_FP_INTERFACE_DATA_CHANGED>
      <CL_FP_PARAMETERS classVersion="1">
        <IMPORT_PARAMETERS>${parameters}
        </IMPORT_PARAMETERS>
        <EXPORT_PARAMETERS/>
        <TABLE_PARAMETERS/>
        <EXCEPTIONS/>
      </CL_FP_PARAMETERS>
    </cls:CL_FP_PARAMETERS>
    <cls:CL_FP_REFERENCE_FIELDS id="o585">
      <CL_FP_INTERFACE_DATA_CHANGED classVersion="1">
        <INTERFACE_DATA href="#o584"/>
      </CL_FP_INTERFACE_DATA_CHANGED>
      <CL_FP_REFERENCE_FIELDS classVersion="1">
        <REFERENCE_FIELDS/>
      </CL_FP_REFERENCE_FIELDS>
    </cls:CL_FP_REFERENCE_FIELDS>
    <cls:CL_FP_GLOBAL_DEFINITIONS id="o586">
      <CL_FP_INTERFACE_DATA_CHANGED classVersion="1">
        <INTERFACE_DATA href="#o584"/>
      </CL_FP_INTERFACE_DATA_CHANGED>
      <CL_FP_GLOBAL_DEFINITIONS classVersion="1">
        <GLOBAL_DATA/><TYPES/><FIELDSYMBOLS/>
      </CL_FP_GLOBAL_DEFINITIONS>
    </cls:CL_FP_GLOBAL_DEFINITIONS>
    <cls:CL_FP_CODING id="o588">
      <CL_FP_INTERFACE_DATA_CHANGED classVersion="1">
        <INTERFACE_DATA href="#o584"/>
      </CL_FP_INTERFACE_DATA_CHANGED>
      <CL_FP_CODING classVersion="1">
        <INPUT_PARAMETERS/><OUTPUT_PARAMETERS/><INITIALIZATION/><FORMS/>
      </CL_FP_CODING>
    </cls:CL_FP_CODING>
  </asx:heap>
</asx:abap>`;
}

export function resolveFieldBindings(
  fields: FormField[],
  bindings: BindingInfo[],
  manualBindings: Record<string, string>
): Record<string, { binding: BindingInfo, adtField?: string }> {
  const resolved: Record<string, { binding: BindingInfo, adtField?: string }> = {};
  const seenTables = new Set<string>();
  const seenStructureFields = new Map<string, Set<string>>();

  // First pass: Apply manual bindings
  fields.forEach(field => {
    const manualMatchVal = manualBindings[field.id];
    if (manualMatchVal) {
      const [bId, fName] = manualMatchVal.split('|');
      const binding = bindings.find(b => b.id === bId);
      if (binding) {
        resolved[field.id] = { binding, adtField: fName };
        if (binding.isTable) {
          seenTables.add(binding.name);
        } else if (fName) {
          if (!seenStructureFields.has(binding.id)) seenStructureFields.set(binding.id, new Set());
          seenStructureFields.get(binding.id)!.add(fName.toUpperCase());
        }
      }
    }
  });

  // Second pass: Apply automatic bindings for unbound fields
  const sortedFields = [...fields].sort((a, b) => {
    if (Math.abs((a.y || 0) - (b.y || 0)) < 20) {
      return (a.x || 0) - (b.x || 0);
    }
    return (a.y || 0) - (b.y || 0);
  });

  sortedFields.forEach(field => {
    if (resolved[field.id]) return;

    const match = findMatchingBinding(field, bindings, seenTables);
    if (match) {
      if (match.isTable) {
        seenTables.add(match.name);
        resolved[field.id] = { binding: match };
      } else {
        const adtFields = parseAdtFields(match.adtFields);
        if (!seenStructureFields.has(match.id)) seenStructureFields.set(match.id, new Set());
        const usedFields = seenStructureFields.get(match.id)!;

        const availableAdtFields = adtFields.filter(f => !usedFields.has(f.toUpperCase()));

        let matchedFieldName = '';

        if (availableAdtFields.length > 0) {
          const fNameNorm = field.name.toUpperCase().replace(/[^A-Z0-9]/g, '');
          const fLabelNorm = (field.label || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

          const exact = availableAdtFields.find(adt => adt.toUpperCase() === field.name.toUpperCase());
          if (exact) {
            matchedFieldName = exact;
          } else {
            const fuzzy = availableAdtFields.find(adt => {
              const adtNorm = adt.toUpperCase().replace(/[^A-Z0-9]/g, '');
              return (adtNorm && fNameNorm && (adtNorm.includes(fNameNorm) || fNameNorm.includes(adtNorm))) ||
                     (adtNorm && fLabelNorm && (adtNorm.includes(fLabelNorm) || fLabelNorm.includes(adtNorm)));
            });
            if (fuzzy) matchedFieldName = fuzzy;
          }

          if (!matchedFieldName) {
            // Fallback to the first available ADT field if no match found
            matchedFieldName = availableAdtFields[0];
          }
        }

        if (!matchedFieldName) {
          // If no ADT fields defined or all are used, ensure the AI's field name is unique
          let uniqueName = field.name.toUpperCase().replace(/[^A-Z0-9_]/g, '_');
          let counter = 1;
          while (usedFields.has(uniqueName)) {
            uniqueName = `${field.name.toUpperCase().replace(/[^A-Z0-9_]/g, '_')}_${counter}`;
            counter++;
          }
          matchedFieldName = uniqueName;
        }

        usedFields.add(matchedFieldName.toUpperCase());
        resolved[field.id] = { binding: match, adtField: matchedFieldName };
      }
    }
  });

  return resolved;
}

export function generateFormXml(
  fields: FormField[], 
  bindings: BindingInfo[], 
  interfaceName: string, 
  formLanguage: string = 'EN',
  version: string = 'v1.1.0',
  manualBindings: Record<string, string> = {}
): string {
  const tableBindings = bindings.filter(b => b.isTable);
  const nonTableBindings = bindings.filter(b => !b.isTable);
  
  // Mapping language to locale
  const localeMap: { [key: string]: string } = {
    'EN': 'en_US',
    'TR': 'tr_TR',
    'DE': 'de_DE',
    'FR': 'fr_FR',
    'ES': 'es_ES'
  };
  const locale = localeMap[formLanguage] || 'en_US';
  const sapLang = formLanguage === 'TR' ? 'T' : (formLanguage === 'EN' ? 'E' : formLanguage.slice(0, 1));

  // Track which screenshot fields are consumed
  const consumedFieldIds = new Set<string>();
  
  const resolvedBindings = resolveFieldBindings(fields, bindings, manualBindings);
  const bindingYCoords = new Map<string, number>();

  fields.forEach(field => {
    const resolved = resolvedBindings[field.id];
    if (resolved?.binding) {
      const currentY = bindingYCoords.get(resolved.binding.id);
      if (currentY === undefined || (field.y || 0) < currentY) {
        bindingYCoords.set(resolved.binding.id, field.y || 0);
      }
    }
  });

  const visualBindingOrder = [...bindings].sort((a, b) => {
    const yA = bindingYCoords.has(a.id) ? bindingYCoords.get(a.id)! : 999999;
    const yB = bindingYCoords.has(b.id) ? bindingYCoords.get(b.id)! : 999999;
    return yA - yB;
  });

  let tableIdx = 0;

  // Generate XDP for all detected fields in visual order, regardless of binding status
  // 1. Group all fields into rows based on Y coordinate
  const rows: FormField[][] = [];
  const sortedFields = [...fields].sort((a, b) => (a.y || 0) - (b.y || 0));

  sortedFields.forEach(field => {
    if (field.type === 'table' || field.type === 'title') {
      rows.push([field]);
    } else {
      const lastRow = rows[rows.length - 1];
      if (lastRow && lastRow[0].type !== 'table' && lastRow[0].type !== 'title') {
        const rowAvgY = lastRow.reduce((sum, f) => sum + (f.y || 0), 0) / lastRow.length;
        if (Math.abs(rowAvgY - (field.y || 0)) <= 18) {
          lastRow.push(field);
          return;
        }
      }
      rows.push([field]);
    }
  });

  const contentXdp = rows.map((row, rIdx) => {
    // Skip title row since it's handled globally above the MAIN subform
    if (row[0].type === 'title') return '';

    if (row[0].type === 'table') {
      const tableField = row[0];
      const resolved = resolvedBindings[tableField.id];
      const binding = resolved?.binding;
      
      const bindingName = binding ? binding.name.toUpperCase().replace(/[^A-Z0-9_]/g, '_') : tableField.name.toUpperCase().replace(/[^A-Z0-9_]/g, '_');
      const tableBindAttr = binding ? `<bind match="dataRef" ref="$.${bindingName}"/>` : `<bind match="none"/>`;
      const dataRowBindAttr = binding ? `<bind match="dataRef" ref="$.DATA[*]"/>` : `<bind match="none"/>`;

      const adtTableFields = binding ? parseAdtFields(binding.adtFields) : [];
      
      // If we have both SAP ADT fields and visual columns, we MUST truncate/filter the ADT fields
      // so it perfectly matches the strictly analyzed visual column count from the AI.
      // This strips out hallucinated backend columns like 'BIRIM' that don't exist on paper.
      let finalTableColumns = adtTableFields.length > 0 ? adtTableFields : (tableField.columns || ['Col 1', 'Col 2', 'Col 3']);
      let tableColumnLabels = tableField.columnLabels || finalTableColumns;

      if (binding && tableField.columns && tableField.columns.length > 0) {
        // Visual extraction is the source of truth for the number of columns.
        // We only take as many ADT bindings as there are physical visual columns.
        finalTableColumns = adtTableFields.slice(0, tableField.columns.length);
        tableColumnLabels = tableField.columnLabels || finalTableColumns;
      }
      
      const defaultWidths = Array(finalTableColumns.length).fill(100 / finalTableColumns.length); // fallback equal widths
      const requestedWidths = tableField.columnWidths && tableField.columnWidths.length === finalTableColumns.length ? tableField.columnWidths : defaultWidths;
      
      // Normalize requested widths to sum up to exactly 190 (which is our 190mm total width)
      const totalRequested = requestedWidths.reduce((a, b) => a + b, 0);
      const normalizedWidthsMm = requestedWidths.map(w => Math.floor((w / totalRequested) * 190));
      
      // Ensure the exact sum aligns exactly to 190mm to prevent table clipping/wrapping by adjusting the last column
      const currentSum = normalizedWidthsMm.reduce((a, b) => a + b, 0);
      normalizedWidthsMm[normalizedWidthsMm.length - 1] += (190 - currentSum);

      const tableHeaderCols = finalTableColumns.map((col, i) => {
        const headerText = replaceTurkishChars(tableColumnLabels[i] || col);
        const colWidth = normalizedWidthsMm[i];
        return `
              <draw w="${colWidth}mm">
                <ui><textEdit><margin/></textEdit></ui>
                <value><text>${headerText}</text></value>
                <font typeface="Arial" size="8pt" weight="bold"/>
                <para vAlign="middle" hAlign="center"/>
                <margin bottomInset="0.5mm" leftInset="0.5mm" rightInset="0.5mm" topInset="0.5mm"/>
                <border><edge/></border>
              </draw>`;
      }).join('');

      const tableDataCols = finalTableColumns.map((col, i) => {
        const colName = col.toUpperCase().replace(/[^A-Z0-9_]/g, '_');
        const colWidth = normalizedWidthsMm[i];
        const cellBindAttr = binding ? `<bind match="dataRef" ref="$.${colName}"/>` : `<bind match="none"/>`;
        return `
              <field minH="8mm" name="${colName}" w="${colWidth}mm">
                <ui><textEdit multiLine="1"><margin/></textEdit></ui>
                <font typeface="Arial" size="8pt"/>
                <margin bottomInset="0.5mm" leftInset="0.5mm" rightInset="0.5mm" topInset="0.5mm"/>
                <para vAlign="middle"/>
                <border><edge/></border>
                ${cellBindAttr}
              </field>`;
      }).join('');

      return `
      <subform layout="table" name="${bindingName}" w="195mm">
        <margin top="5mm" bottom="5mm"/>
        ${tableBindAttr}
        <subform id="overflowLeader_${rIdx}" layout="row" name="overflowLeader" w="195mm">
          ${tableHeaderCols}
          <assist role="TH"/>
          <occur max="-1"/>
          <bind match="none"/>
        </subform>
        <subform layout="row" name="DATA" w="195mm">
          ${tableDataCols}
          <assist role="TR"/>
          <occur max="-1"/>
          ${dataRowBindAttr}
        </subform>
        <occur min="0"/>
        <bind match="none"/>
        <keep intact="none"/>
        <overflow leader="overflowLeader_${rIdx}"/>
      </subform>`;
    } else {
      // It's a row of fields/barcodes
      // Sort items purely by X horizontally
      const sortedRow = [...row].sort((a, b) => (a.x || 0) - (b.x || 0));
      
      const fieldsXdp = sortedRow.map(f => {
        let fieldName = replaceTurkishChars(f.name).toUpperCase().replace(/[^A-Z0-9_]/g, '_');
        if (/^[0-9_]/.test(fieldName)) fieldName = `F${fieldName}`;
        const label = replaceTurkishChars(f.label || '');
        
        const resolved = resolvedBindings[f.id];
        const bindingName = resolved?.binding?.name.toUpperCase().replace(/[^A-Z0-9_]/g, '_');
        const adtField = resolved?.adtField?.toUpperCase().replace(/[^A-Z0-9_]/g, '_');
        
        let bindTag = `<bind match="none"/>`;
        if (bindingName) {
          if (adtField) {
            bindTag = `<bind match="dataRef" ref="$.${bindingName}.${adtField}"/>`;
          } else {
            bindTag = `<bind match="dataRef" ref="$.${bindingName}"/>`;
          }
        }

        if (f.type === 'barcode') {
          const isQr = f.barcodeType === 'qrcode';
          const barcodeType = isQr ? 'qrcode' : 'code128A';
          const dataLength = f.barcodeValue ? f.barcodeValue.length : 10;
          const defaultValue = Array.from({ length: dataLength }, (_, i) => (i % 9) + 1).join('');
          const barcodeAttrs = isQr 
            ? `dataLength="${dataLength}" type="qrcode" moduleWidth="0.015in" moduleHeight="0.015in"`
            : `checksum="auto" dataLength="${dataLength}" textLocation="belowEmbedded" type="${barcodeType}" wideNarrowRatio="fixed"`;

          return `
          <field h="15mm" name="${fieldName}" w="45mm">
            <ui><barcode ${barcodeAttrs}/></ui>
            <font typeface="Courier New" size="10pt"/>
            <value><text>${defaultValue}</text></value>
            ${bindTag}
            <margin bottomInset="1mm" leftInset="1mm" rightInset="1mm" topInset="1mm"/>
          </field>`;
        }
        
        // Dynamic field width calculation based on number of items in this exact row
        const fieldWidth = `${Math.floor(188 / sortedRow.length)}mm`;
        const captionPlacement = 'left';
        const captionReserve = '30mm';
        const fieldHeight = '9mm';

        return `
          <field h="${fieldHeight}" name="${fieldName}" w="${fieldWidth}">
            <ui><textEdit><margin/></textEdit></ui>
            <font typeface="Arial" size="9pt"/>
            <margin bottomInset="0.5mm" leftInset="2mm" rightInset="2mm" topInset="0.5mm"/>
            <para vAlign="middle"/>
            <caption reserve="${captionReserve}" placement="${captionPlacement}">
              <font typeface="Arial" size="9pt" weight="bold"/>
              <value><text>${label || fieldName}:</text></value>
              <para vAlign="middle"/>
            </caption>
            ${bindTag}
            ${f.hasBorder ? '<border><edge presence="hidden"/><edge presence="hidden"/><edge stroke="solid"/><edge presence="hidden"/><corner/></border>' : '<border><edge presence="hidden"/><edge presence="hidden"/><edge presence="hidden"/><edge presence="hidden"/><corner/></border>'}
          </field>`;
      }).join('');

      return `
      <subform layout="lr-tb" name="Row_${rIdx}" w="195mm">
        <margin bottomInset="2mm" leftInset="2mm" rightInset="2mm" topInset="2mm"/>
        <bind match="none"/>
        ${fieldsXdp}
      </subform>`;
    }
  }).join('\n');

  const timestamp = new Date().toISOString().split('.')[0] + 'Z';
  const guid = generateGuid();
  const visualTableBindings = visualBindingOrder.filter(b => b.isTable);
  const visualNonTableBindings = visualBindingOrder.filter(b => !b.isTable);

  const titleField = fields.find(f => f.type === 'title');
  const pageTitle = replaceTurkishChars(titleField ? (titleField.label || titleField.name) : '');

  const titleSubform = pageTitle ? `
      <subform layout="tb" name="TITLE_AREA" w="200mm">
        <draw h="15mm" name="FORM_TITLE" w="200mm">
          <ui><textEdit/></ui>
          <value>
            <text>${pageTitle}</text>
          </value>
          <font typeface="Arial" size="16pt" weight="bold"/>
          <para hAlign="center" vAlign="middle"/>
        </draw>
        <margin bottomInset="5mm"/>
      </subform>` : '';

  const xdpContent = `<?xml version="1.0" encoding="utf-8"?>
<?xfa generator="AdobeLiveCycleDesigner_V11.0.9.20240701.1.52_SAP" APIVersion="3.6.24183.0"?><xdp:xdp xmlns:xdp="http://ns.adobe.com/xdp/" timeStamp="${timestamp}" uuid="${guid}">
  <template xmlns:xliff="urn:oasis:names:tc:xliff:document:1.1" xmlns="http://www.xfa.org/schema/xfa-template/3.3/">
    <?formServer defaultPDFRenderFormat acrobat10.0dynamic?>
    <subform layout="tb" locale="${locale}" name="data" restoreState="auto">
      <pageSet>
        <pageArea id="Page1" name="Page1">
          <contentArea h="280mm" w="200mm" x="5mm" y="5mm"/>
          <medium long="297mm" short="210mm" stock="a4"/>
        </pageArea>
      </pageSet>
      
      ${titleSubform}

      <subform layout="tb" name="MAIN" w="200mm">
        ${contentXdp}
      </subform>
    </subform>
  </template>
  <config xmlns="http://www.xfa.org/schema/xci/3.0/">
    <agent name="designer">
      <destination>pdf</destination>
      <common>
        <template>
          <base>http://sap-server:1083/sap/bc/fp/form/layout/</base>
        </template>
      </common>
    </agent>
    <present>
      <pdf>
        <version>1.7</version>
        <adobeExtensionLevel>8</adobeExtensionLevel>
      </pdf>
      <common>
        <data>
          <xsl><uri/></xsl>
          <outputXSL><uri/></outputXSL>
        </data>
      </common>
      <xdp>
        <packets>*</packets>
      </xdp>
    </present>
  </config>
  <connectionSet xmlns="http://ns.adobe.com/xfa/xfa-connection-set/2.8/">
    <xsdConnection dataDescription="data" name="${interfaceName.toUpperCase()}">
      <uri/>
      <rootElement>data</rootElement>
    </xsdConnection>
  </connectionSet>
  <xfa:datasets xmlns:xfa="http://www.xfa.org/schema/xfa-data/1.0/">
    <xfa:data xfa:dataNode="dataGroup"/>
    <dd:dataDescription xmlns:dd="http://ns.adobe.com/data-description/" dd:name="data">
      <data>
        ${visualBindingOrder.map(b => {
          if (b.isTable) {
            const tableName = b.name.toUpperCase().replace(/[^A-Z0-9_]/g, '_');
            const adtTableFields = parseAdtFields(b.adtFields);
            
            // Get visual table columns specifically matched for this binding
            const visualTableField = fields.find(f => f.type === 'table' && resolvedBindings[f.id]?.binding?.id === b.id);
            let finalTableColumns = adtTableFields.length > 0 ? adtTableFields : (visualTableField?.columns || []);

            if (visualTableField?.columns && visualTableField.columns.length > 0 && adtTableFields.length > 0) {
              finalTableColumns = adtTableFields.slice(0, visualTableField.columns.length);
            }

            return `
        <${tableName} dd:minOccur="0">
          <DATA dd:maxOccur="-1">
            ${finalTableColumns.map(col => `<${col.toUpperCase().replace(/[^A-Z0-9_]/g, '_')}/>`).join('\n            ')}
          </DATA>
        </${tableName}>`;
          } else {
            const bName = b.name.toUpperCase().replace(/[^A-Z0-9_]/g, '_');
            const adtFields = parseAdtFields(b.adtFields);
            
            // Use ADT fields directly to ensure exact match with interface
            let allFields: { name: string }[] = [];
            if (adtFields.length > 0) {
              allFields = adtFields.map(adt => ({ name: adt }));
            } else {
              // Fallback if no ADT fields provided: use resolved visual fields
              const uniqueNames = new Set<string>();
              fields.forEach(f => {
                const resolved = resolvedBindings[f.id];
                if (resolved?.binding?.id === b.id) {
                  const name = (resolved.adtField || f.name).toUpperCase().replace(/[^A-Z0-9_]/g, '_');
                  if (!uniqueNames.has(name)) {
                    uniqueNames.add(name);
                    allFields.push({ name });
                  }
                }
              });
            }
            
            return `
        <${bName}>
          ${allFields.map(f => `<${f.name.toUpperCase().replace(/[^A-Z0-9_]/g, '_')}/>`).join('\n          ')}
        </${bName}>`;
          }
        }).join('\n')}
      </data>
    </dd:dataDescription>
  </xfa:datasets>
</xdp:xdp>`;

  const base64Xdp = toBase64(xdpContent);

  // ABAP Heap Generation
  const contextId = "o100";
  const layoutId = "o200";
  
  // Node IDs for bindings
  const nodeIds = visualBindingOrder.map((_, i) => `o_node_${i}`);

  let heapXml = `
    <cls:CL_FP_LAYOUT id="${layoutId}">
      <CL_FP_LAYOUT classVersion="1">
        <TRANSLATION_TYPE/>
        <CACHE_INFO>${timestamp}${guid}$0${locale}$v1.0$?</CACHE_INFO>
        <LAYOUT_TYPE>S</LAYOUT_TYPE>
        <FORM_TECH/>
      </CL_FP_LAYOUT>
    </cls:CL_FP_LAYOUT>
    <cls:CL_FP_CONTEXT id="${contextId}">
      <CL_FP_NODE classVersion="1">
        <ID>${generateGuid().replace(/-/g, '').toUpperCase()}</ID>
        <NAME>CONTEXT</NAME>
        <GENERATED/>
        <STATE>A</STATE>
        <CONDITION/>
        <PARENT/>
        <SUCCESSOR/>
        <CHILD ${nodeIds.length > 0 ? `href="#${nodeIds[0]}"` : ''}/>
      </CL_FP_NODE>
      <CL_FP_CONTEXT classVersion="1"/>
    </cls:CL_FP_CONTEXT>
`;

  // Bindings in Heap
  visualBindingOrder.forEach((binding, bIdx) => {
    const bName = binding.name.toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    const nodeId = nodeIds[bIdx];
    const nextNodeId = bIdx < nodeIds.length - 1 ? nodeIds[bIdx + 1] : '';
    
    if (binding.isTable) {
      const adtTableFields = parseAdtFields(binding.adtFields);
      const visualTableField = fields.find(f => f.type === 'table' && resolvedBindings[f.id]?.binding?.id === binding.id);
      
      let finalTableColumns = adtTableFields.length > 0 ? adtTableFields : (visualTableField?.columns || []);
      if (visualTableField?.columns && visualTableField.columns.length > 0 && adtTableFields.length > 0) {
        finalTableColumns = adtTableFields.slice(0, visualTableField.columns.length);
      }
      
      const loopId = nodeId;
      const loopDataId = `o_loop_data_${bIdx}`;
      const loopConditionId = `o_loop_cond_${bIdx}`;

      heapXml += `
    <cls:CL_FP_CONDITION id="${loopConditionId}">
      <CL_FP_CONDITION classVersion="1">
        <NODE href="#${loopId}"/>
        <CONDITIONS/>
      </CL_FP_CONDITION>
    </cls:CL_FP_CONDITION>
    <cls:CL_FP_LOOP id="${loopId}">
      <CL_FP_NODE classVersion="1">
        <ID>${generateGuid().replace(/-/g, '').toUpperCase()}</ID>
        <NAME>${bName}</NAME>
        <GENERATED/>
        <STATE>A</STATE>
        <CONDITION href="#${loopConditionId}"/>
        <PARENT href="#${contextId}"/>
        <SUCCESSOR ${nextNodeId ? `href="#${nextNodeId}"/>` : '/>'}
        <CHILD href="#${loopDataId}"/>
      </CL_FP_NODE>
      <CL_FP_LOOP classVersion="1">
        <TABLE_NAME>${bName}</TABLE_NAME>
        <LOOP_INTO>X</LOOP_INTO>
        <WORK_AREA>${bName}</WORK_AREA>
        <FIRST_LINE>0000000000</FIRST_LINE>
        <LAST_LINE>0000000000</LAST_LINE>
        <WHERE_CONDITION href="#${loopConditionId}"/>
        <SORTED/>
        <CONTROL_LEVEL/>
      </CL_FP_LOOP>
    </cls:CL_FP_LOOP>
    <cls:CL_FP_LOOP_DATA id="${loopDataId}">
      <CL_FP_NODE classVersion="1">
        <ID>${generateGuid().replace(/-/g, '').toUpperCase()}</ID>
        <NAME>DATA</NAME>
        <GENERATED/>
        <STATE>A</STATE>
        <CONDITION/>
        <PARENT href="#${loopId}"/>
        <SUCCESSOR/>
        ${finalTableColumns.length > 0 ? `<CHILD href="#o_col_${bIdx}_0"/>` : '<CHILD/>'}
      </CL_FP_NODE>
      <CL_FP_LOOP_DATA classVersion="1"/>
    </cls:CL_FP_LOOP_DATA>`;

      // Table Column Fields in Heap
      finalTableColumns.forEach((col, i) => {
        const currentId = `o_col_${bIdx}_${i}`;
        const nextId = i < finalTableColumns.length - 1 ? `o_col_${bIdx}_${i + 1}` : '';
        const colName = col.toUpperCase().replace(/[^A-Z0-9_]/g, '_');
        
        heapXml += `
    <cls:CL_FP_DATA id="${currentId}">
      <CL_FP_NODE classVersion="1">
        <ID>${generateGuid().replace(/-/g, '').toUpperCase()}</ID>
        <NAME>${colName}</NAME>
        <GENERATED>X</GENERATED>
        <STATE>A</STATE>
        <CONDITION/>
        <PARENT href="#${loopDataId}"/>
        ${nextId ? `<SUCCESSOR href="#${nextId}"/>` : '<SUCCESSOR/>'}
        <CHILD/>
      </CL_FP_NODE>
      <CL_FP_DATA classVersion="1">
        <FIELD>${bName}-${colName}</FIELD>
        <FIELD_LABEL/>
      </CL_FP_DATA>
    </cls:CL_FP_DATA>`;
      });
    } else {
      const adtFields = parseAdtFields(binding.adtFields);
      
      // Use ADT fields directly to ensure exact match with interface
      let allFields: { name: string }[] = [];
      if (adtFields.length > 0) {
        allFields = adtFields.map(adt => ({ name: adt }));
      } else {
        // Fallback if no ADT fields provided: use resolved visual fields
        const uniqueNames = new Set<string>();
        fields.forEach(f => {
          const resolved = resolvedBindings[f.id];
          if (resolved?.binding?.id === binding.id) {
            const name = (resolved.adtField || f.name).toUpperCase().replace(/[^A-Z0-9_]/g, '_');
            if (!uniqueNames.has(name)) {
              uniqueNames.add(name);
              allFields.push({ name });
            }
          }
        });
      }

      heapXml += `
    <cls:CL_FP_STRUCTURE id="${nodeId}">
      <CL_FP_NODE classVersion="1">
        <ID>${generateGuid().replace(/-/g, '').toUpperCase()}</ID>
        <NAME>${bName}</NAME>
        <GENERATED/>
        <STATE>A</STATE>
        <CONDITION/>
        <PARENT href="#${contextId}"/>
        ${nextNodeId ? `<SUCCESSOR href="#${nextNodeId}"/>` : '<SUCCESSOR/>'}
        <CHILD ${allFields.length > 0 ? `href="#o_ntf_${bIdx}_0"` : ''}/>
      </CL_FP_NODE>
      <CL_FP_STRUCTURE classVersion="1">
        <FIELD>${bName}</FIELD>
        <FIELD_LABEL/>
      </CL_FP_STRUCTURE>
    </cls:CL_FP_STRUCTURE>`;

      // Fields under this structure
      allFields.forEach((f, fIdx) => {
        const currentFId = `o_ntf_${bIdx}_${fIdx}`;
        const nextFId = fIdx < allFields.length - 1 ? `o_ntf_${bIdx}_${fIdx + 1}` : '';
        const fieldName = f.name.toUpperCase().replace(/[^A-Z0-9_]/g, '_');

        heapXml += `
    <cls:CL_FP_DATA id="${currentFId}">
      <CL_FP_NODE classVersion="1">
        <ID>${generateGuid().replace(/-/g, '').toUpperCase()}</ID>
        <NAME>${fieldName}</NAME>
        <GENERATED>X</GENERATED>
        <STATE>A</STATE>
        <CONDITION/>
        <PARENT href="#${nodeId}"/>
        ${nextFId ? `<SUCCESSOR href="#${nextFId}"/>` : '<SUCCESSOR/>'}
        <CHILD/>
      </CL_FP_NODE>
      <CL_FP_DATA classVersion="1">
        <FIELD>${bName}-${fieldName}</FIELD>
        <FIELD_LABEL/>
      </CL_FP_DATA>
    </cls:CL_FP_DATA>`;
      });
    }
  });

  return `<?xml version="1.0" encoding="utf-8"?>
<asx:abap version="1.0" xmlns:asx="http://www.sap.com/abapxml">
  <asx:values>
    <FPFORM>
      <NAME/>
      <STATE>A</STATE>
      <ORIGINALLANGUAGE>${sapLang}</ORIGINALLANGUAGE>
    </FPFORM>
    <VERSION>1</VERSION>
    <TYPE/>
    <INTERFACE>${interfaceName.toUpperCase()}</INTERFACE>
    <OFFLINEHANDLER/>
    <DATAPROVIDER/>
    <FRTYPE/>
    <CNTSET/>
    <FNTEMB/>
    <CONTEXT href="#${contextId}"/>
    <CONTEXTT>
      <FPCONTEXTT>
        <NAME/>
        <STATE/>
        <LANGUAGE>${sapLang}</LANGUAGE>
        <ID/>
        <TEXT>Generated Context</TEXT>
      </FPCONTEXTT>
    </CONTEXTT>
    <LAYOUT href="#${layoutId}"/>
    <LAYOUTT>
      <FPLAYOUTT>
        <NAME/>
        <STATE/>
        <LANGUAGE>${sapLang}</LANGUAGE>
        <ID/>
        <DIRTY/>
        <LAYOUT>${base64Xdp}</LAYOUT>
        <LAYOUTM/>
      </FPLAYOUTT>
    </LAYOUTT>
  </asx:values>
  <asx:heap xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:abap="http://www.sap.com/abapxml/types/built-in" xmlns:cls="http://www.sap.com/abapxml/classes/global" xmlns:dic="http://www.sap.com/abapxml/types/dictionary">
    ${heapXml}
  </asx:heap>
</asx:abap>`;
}




