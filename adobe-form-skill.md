---
name: design-adobe-form
description: Generate interface and the layout design for Adobe Form.
---

# Develop SAP Adobe Form Interface and Layout

Design and implement SAP Adobe Form interfaces and layouts with data binding, structure mapping, and form element configuration.

This skill covers the full Adobe Form development workflow in SAP — from creating the form interface in transaction SFP, defining import parameters and structures, to designing the layout in Adobe LiveCycle Designer with proper data binding, subform hierarchies, and field mappings. Unlike Smart Forms which use a tree-based layout, Adobe Forms use XFA (XML Forms Architecture) and require explicit binding between the ABAP interface and the LiveCycle layout.

## Smart Defaults (apply silently, do NOT ask)

| Setting | Default | Rationale |
|---|---|---|
| Form name | `Z<OBJECT_NAME>` | All custom Adobe Forms must use Z/Y namespace prefix |
| Interface name | Same as form name | SAP links interface and form under the same name in SFP |
| Import parameter name | `IS_<STRUCTURE_NAME>` | Standard ABAP naming convention for importing structures |
| Table parameter name | `IT_<TABLE_NAME>` | Standard ABAP naming convention for importing tables |
| Language | `sy-langu` | Form renders in current user session language by default |
| Output format | PDF | Adobe Forms default output is PDF via FP_JOB_OPEN/CLOSE |
| Printer destination | `LP01` | Standard default printer destination for spool output |
| Dialog mode | `nodialog = abap_true` | Background/batch printing suppresses print dialog |
| Subform layout | Flowed | Flowed subforms expand dynamically with data; positioned is fixed |
| Data binding | Normal | Normal binding links fields directly to interface data nodes |
| Page size | A4 Portrait | Change to label dimensions (e.g. 100×150mm) when form type is a label |
| Page size for labels | 100×150mm | Common warehouse label size — adjust per physical label stock |

## Input

The user provides a business object or print program context for which an Adobe Form needs to be developed 
(e.g., `ZEWM001_GRC_GOODS_RECEIPT`, `ZSD002_INVOICE_PRINT`).

Only the **form name** is required. If the user provides just a form name, apply Smart Defaults and proceed immediately.
User should also indicate the technical specification for the Adobe Form output like the scenario that is going to fetch related tables/fields and their matchings into the output.

User may also provide an image of the desired output form (mostly designed in Excel by 
rectangles/boxes, PowerPoint shapes, or hand-drawn sketches) and they put SAP table/field 
names on the boxes to indicate which section's data comes from where.

When an image is provided, it is the PRIMARY source of truth for layout design — the AI must replicate the 
exact visual structure, proportions, section positions, and field placement shown in the 
image. Textual descriptions and technical specifications are secondary to the image layout.


Optionally, the user may specify:
- **Interface structure** (default: single flat structure `IS_PRINT` of type `Z<PACKAGE_NAME>_S_<MEANINGFUL_NAME>`)
- **Table parameters** (default: none — add only if form contains repeating data like line items)
- **Output destination** (default: `LP01`)
- **Language** (default: `sy-langu`)
- **Package** (default: `$TMP`)
- **Transport request** (only needed for non-`$TMP` packages)
- **Form layout type** (default: Flowed — use Positioned only for fixed-position label/barcode forms)
- **Barcode fields** (default: none — specify if GS1 or other barcode formats are required)

## Step 1: Gather Form Context and Design Requirements

Read the form interface, related ABAP structures, print program, and any existing form layout to understand 
the full data model before designing the interface or layout.

If user provides an image for the output form, treat it as the authoritative layout blueprint. The generated Adobe Form layout MUST replicate:

- Exact section positions (top/left/width/height proportions relative to page)
- Number of columns and rows in any table sections
- Visual grouping of fields (which fields share a row, which are stacked vertically)
- Border and box styling (which sections have visible borders/boxes vs no borders)
- Label vs value field pairing (left label + right value, or label above value)
- Barcode placement and relative size to surrounding fields
- Logo/image position (top-left, top-center, top-right of header)
- Section dividers, lines, and visual separators

Even if some field names in the image are unknown or not in the technical specification, 
preserve the placeholder in the layout with a comment — do NOT reposition or remove 
sections to compensate for missing data.

### 1a. Read the Form Interface and Layout (if exists)

Check if the Adobe Form already exists in the system:

```
SAPRead(type="FORM", name="<form_name>", format="structured")
```

This returns JSON with metadata (description, package, interface definition, layout status). 
The `interface` field contains existing parameter definitions — useful for understanding 
what data is already mapped without a separate fetch.

Alternatively, for just the interface source:

```
SAPRead(type="FORM", name="<form_name>")
```

If form interface and layout do not exist, it means that you need to create the form interface and the form layout given the print structures in the step 1b.

### 1b. Read the Print Structure

Read the ABAP structure that will be passed as the main import parameter to the form:

```
SAPRead(type="STRU", name="<structure_name>")
```

Returns all fields with their types, lengths, descriptions and domain values. 
Use this to understand what data is available for binding to form fields, 
barcodes, and dynamic sections. Pay attention to:
- Currency/quantity fields (require reference fields for unit/currency)
- Date/time fields (may need formatting before display)
- Long text fields (may need special handling in layout — scrollable subforms or overflow)
- Barcode fields (identify GS1 application identifiers if present)

### 1c. Read the Print Program or Function Module

Read the ABAP program or function module that calls the Adobe Form to understand 
how data is populated before being passed to the form:

```
SAPRead(type="PROG", name="<program_name>")
```

or for a function module:

```
SAPRead(type="FUNC", name="<function_module_name>")
```

This gives full context on:
- How the import structure is filled (field by field mapping logic)
- FP_JOB_OPEN / FP_JOB_CLOSE parameters (output destination, dialog mode)
- Any pre-formatting of dates, barcodes, or concatenated text fields
- Table parameters passed for repeating line item sections

### 1d. Get Structure Dependency Context

```
SAPContext(type="STRU", name="<structure_name>")
```

Automatically extracts all nested structures and domain values. This gives you:
- Flat vs. nested field hierarchy for data binding decisions
- Domain fixed values (useful for conditional formatting in layout)
- Currency/quantity reference field relationships
- Any included structures that map to subform sections

For deep nested structures with multiple includes:

```
SAPContext(type="STRU", name="<structure_name>", depth=2)
```

### 1e. (Optional) Read Existing Similar Forms for Reference

If a similar form exists in the system, read it for layout and binding patterns:

```
SAPRead(type="FORM", name="<similar_form_name>", format="structured")
```

Analyze existing forms to:
- Follow established naming conventions for subforms and fields
- Reuse proven barcode binding patterns (GS1, SSCC, EAN128)
- Understand existing master page and page set structure
- Avoid duplicating work already done in related forms

### 1f. Analyze Layout Design from Image (REQUIRED if image provided)

If the user provides a sketch, screenshot, or image of the desired form layout, 
this step is MANDATORY and must be completed before Step 2:

```
ImageAnalyze(source="<uploaded_image>")
```

ImageAnalyze now returns **structured JSON** with the following shape:

```json
{
  "page": { "orientation": "portrait|landscape", "size": "A4|...", "widthMm": 210, "heightMm": 297 },
  "fields": [
    { "name": "SSCC_BARKOD", "label": "SSCC", "type": "barcode", "bindingPath": "$record.IS_PRINT.SSCC_BARKOD",
      "position": { "x": "5%", "y": "10%", "width": "60%", "height": "15%" },
      "barcodeType": "GS1-128", "unresolved": false },
    { "name": "UNNAMED", "label": "", "type": "text",
      "position": { "x": "65%", "y": "10%", "width": "30%", "height": "15%" },
      "unresolved": true }
  ],
  "sections": [ ... ]
}
```

**MANDATORY RULE — Unnamed Box Clarification:**

After ImageAnalyze() returns, check every item in the `fields` array for `"unresolved": true`.

If ANY unnamed boxes are detected, **STOP** and output:

```
I detected [N] unnamed section(s) in the image at the following positions:
- Section at position (x: ~30%, y: ~45%): no field name visible
...
Please provide the ABAP field name for each section before I proceed.
```

**Do NOT continue to Step 2 until all unresolved fields are named by the user.**

Once the user provides field names, merge them into the fields array (replace `"UNNAMED"` with the actual ABAP field name and set `"unresolved": false`).

#### Page Dimensions and Orientation
- Detected automatically in the JSON `page` object
- Use for subform coordinate calculations in Step 4

#### Section Extraction
- All sections are in the `sections` array with position, border, and field name references
- Each field in `fields` has an estimated position in % or mm

#### Barcode Detection
- Barcode fields have `"type": "barcode"` and `"barcodeType"` set
- Use `barcodeType` to set the correct barcode object type in LiveCycle Designer

#### Output of Image Analysis
Before proceeding to Step 2, confirm the structured field list with the user:

```
Detected [N] fields in the form image:
1. [FIELD_NAME] — [type] at [position]
2. ...

[If any unresolved]: I need ABAP field names for [N] unnamed section(s) before proceeding.
```

> The structured JSON output from ImageAnalyze is the direct input for FormWrite() in Step 4.
> Every resolved field will be used to generate the XDP template embedded in the SAP form layout.

If a field label in the image cannot be matched to any field in the print structure:
- The field is already marked as `"unresolved": true` by ImageAnalyze
- List all unresolved fields and ask the user for clarification BEFORE proceeding to Step 2
- Only proceed to Step 2 after all unresolved fields are either 
  mapped to a structure field or explicitly confirmed as static text

## Step 2: Analyze Form Data and Propose Interface and Layout Design

For each section of the form, analyze the structure fields and layout requirements 
to identify interface parameters, subform hierarchy, and field binding strategy.

### Interface Parameter Classification

Classify each data element from the print structure:

| Category | What to Look For | Interface Strategy |
|---|---|---|
| **Header Data** | Single value fields (document number, date, company) | Flat importing structure `IS_<NAME>` |
| **Line Item Data** | Repeating rows (material, quantity, price per item) | Table parameter `IT_<NAME>` |
| **Barcode Fields** | GS1/SSCC/EAN128 composite strings already built in ABAP | Simple CHAR field in structure — bind directly to barcode object in layout |
| **Formatted Text** | Dates pre-formatted as DD.MM.YYYY, amounts as strings | CHAR field — no additional formatting needed in layout |
| **Currency/Quantity** | Numeric fields with unit/currency reference | Require companion unit field — bind both in layout |
| **Conditional Fields** | Fields that may be initial/empty | Use layout visibility binding or check-empty condition in subform |
| **Image/Logo** | Company logo or product image | Pass as RAW/XSTRING in interface or embed statically in layout |

### Layout Section Classification

For each visual section of the form, classify and plan the layout approach:

| Section Type | Layout Element | Notes |
|---|---|---|
| **Page Header** | Master Page header area | Repeats on every page — place logo, company name, form title |
| **Document Header** | Positioned subform on body page | Fixed position fields like document number, date, plant |
| **Line Items Table** | Flowed table subform | Grows dynamically with `IT_` table data — set occurrence min=0 max=unbounded |
| **Subtotal / Total Row** | Flowed subform after table | Binds to aggregated fields in header structure |
| **Barcode Section** | Positioned subform | Use exact coordinates — barcode object with GS1-128 or DataMatrix type |
| **Footer** | Master Page footer area | Page number, print date — use `$record.pageNum` and `$record.pageCount` |
| **Signature/Stamp Area** | Positioned subform | Static layout — no data binding needed |

### Analysis Per Form Section

For each identified section, determine:
- **Data source**: Which structure/table field provides the data
- **Binding path**: Full XFA binding expression (e.g., `$record.IS_PRINT.SSCC_BARKOD`)
- **Visibility rule**: When should this section be hidden (e.g., `$.rawValue == ""`)
- **Overflow behavior**: Does content overflow to next page (flowed) or stay fixed (positioned)
- **Barcode specification**: Type (GS1-128, DataMatrix, QR), data format, quiet zone requirements
- **Font and formatting**: Size, bold/regular, alignment, decimal format for numeric fields

### Output to User

Present the identified interface parameters and layout sections as a structured proposal:

```
Structured proposal below is an example, you need to define a proposal according to the user inputs.

Proposed Adobe Form design for ZEWM_GRC_GOODS_RECEIPT:

Interface Parameters:
  1. [IMPORT] IS_PRINT TYPE ZEWM_S_GOODS_RECP_PRNT
     → Contains all header, barcode, and material fields

Layout Sections:
  2. [MASTER PAGE] Page Header
     → Logo (static image) + Form title "Mal Kabul Etiketi"
     → Repeat on all pages

  3. [BODY - POSITIONED] SSCC Barcode Section
     → Barcode object: GS1-128
     → Binding: $record.IS_PRINT.SSCC_BARKOD
     → Text below barcode: $record.IS_PRINT.SSCC_TEXT

  4. [BODY - POSITIONED] Document Info Section
     → Plant: $record.IS_PRINT.PLANT
     → Supplier: $record.IS_PRINT.SUPPLIER
     → Print date/time: $record.IS_PRINT.ETKTYRTTRH

  5. [BODY - POSITIONED] Material/Batch Section
     → SKU Code/Description: $record.IS_PRINT.SKU_KOD
     → Batch: $record.IS_PRINT.BATCH
     → Expiry date: $record.IS_PRINT.SKT
     → Manufacturing date/time: $record.IS_PRINT.URTM_TRH

  6. [BODY - POSITIONED] GS1 Composite Barcode Section
     → Barcode object: GS1-128
     → Binding: $record.IS_PRINT.MLZM_BATCH_BRCD
     → Text below: $record.IS_PRINT.MLZM_BTCH_TEXT

  7. [BODY - POSITIONED] Quantity Section
     → Quantity: $record.IS_PRINT.MIKTAR
     → Unit: $record.IS_PRINT.MEINS
     → Pallet count: $record.IS_PRINT.PLT_SYC
```

If image was provided in Step 1f, annotate each layout section in the proposal 
with its source:
  → [FROM IMAGE] means section detected from image layout map
  → [FROM STRUCTURE] means section derived from print structure analysis only
  → [UNRESOLVED] means section visible in image but field not found in structure

Ask the user: **"Should I proceed with this interface and layout design? 
(yes / adjust specific sections / add missing fields?)"**

If the user says "yes" or confirms, proceed to Step 3.

## Step 3: Fetch Adobe Form Framework Reference and Design Patterns

Use mcp-sap-docs to get the latest SAP Adobe Forms development patterns, 
LiveCycle Designer binding syntax, and FP_ function module reference.

### 3a. Fetch Adobe Forms Core Documentation

```
search("SAP Adobe Forms SFP interface layout design")
```

```
search("FP_JOB_OPEN FP_JOB_CLOSE FP_FUNCTION_MODULE_NAME Adobe Forms")
```

```
search("Adobe LiveCycle Designer XFA data binding subform")
```

Use the returned documentation to inform the generated interface code and layout binding patterns.

### 3b. Fetch Barcode and GS1 Pattern Reference

If the form contains barcode fields (identified in Step 2):

```
search("SAP Adobe Forms barcode GS1-128 DataMatrix binding")
```

```
search("GS1 application identifier SSCC EAN128 Adobe Forms")
```

Key things to verify from documentation:
- Correct barcode object type names in LiveCycle Designer (GS1-128, DataMatrix, PDF417, QR Code, Code 128 barcodes)
- Quiet zone and module width settings for each barcode type
- Whether to use `encode` script or direct binding for composite GS1 strings
- GS1 FNC1 character handling in XFA barcode objects

### 3c. Fetch Layout and Subform Pattern Reference

```
search("Adobe LiveCycle Designer flowed positioned subform pagination")
```

```
search("SAP Adobe Forms table repeating subform line items binding")
```

```
search("Adobe Forms master page header footer page number")
```

Key things to verify:
- Correct subform `occur` settings for repeating line item sections (`min=0`, `max=-1` for unlimited)
- Flowed vs positioned subform interaction on same body page
- Master page binding for page header and footer elements
- `$record.pageNum` and `$record.pageCount` syntax for page numbering
- Overflow leader/trailer subform patterns for multi-page tables

### 3d. Fetch ABAP Interface and Print Program Pattern Reference

```
search("ABAP Adobe Forms SFPOUTPUTPARAMS SFPDOCPARAMS interface")
```

```
search("SAP Adobe Forms calling function module ABAP print program")
```

Key things to verify:
- Correct `SFPOUTPUTPARAMS` field names (`nodialog`, `reqimm`, `dest`)
- Correct `SFPDOCPARAMS` field names for language and format settings
- `FP_FUNCTION_MODULE_NAME` import/export parameter names
- Exception handling pattern for `FP_JOB_OPEN`, FM call, and `FP_JOB_CLOSE`
- `RS_TESTFRAME_CALL` check pattern for SE78/SFP test frame compatibility

### 3e. (Optional) Fetch Image Integration Reference

If the form contains logo or image fields identified in Step 1f:

```
search("SAP Adobe Forms image field static embedded SE78 transaction")
```

```
search("Adobe LiveCycle Designer image object binding XSTRING RAW")
```

Key things to verify:
- How to embed static images via SE78 (Graphics Management transaction)
- How to pass dynamic images via XSTRING field in the interface structure
- Correct image object binding syntax in LiveCycle Designer
- Supported image formats (PNG, JPEG, BMP) and size recommendations for labels

## Step 4: Generate Adobe Form Interface, Layout Design, and Print Program

Structure definition below is an example, you need to define a structure according to the user inputs.

Generate the complete Adobe Form implementation following this structure:

### 4a-AUTO. Automated SAP Upload via ARC-1 MCP Tools (On-Premise)

ARC-1 supports two generations of Adobe Form objects via different ADT endpoints. Detect which is
available on the system and use the appropriate path. **There is no `FormWrite` tool** — use
`SAPWrite` and direct ADT calls as described below.

---

#### Generation Detection

| Object Type | ADT Path | SAP_BASIS | ARC-1 Type Code |
|---|---|---|---|
| **New AFF-based** (SFPF/5F) | `/sap/bc/adt/formobjects/sfpf5f/` | Any (8.16+ preferred) | `SFPF` |
| **Classic SFP** (SFPF/5F old) | `/sap/bc/adt/vit/wb/object_type/sfpf5f/` | Any | GUI only (SFP tcode) |
| **Classic Interface** (SFPI/5I) | `/sap/bc/adt/vit/wb/object_type/sfpi5i/` | Any | GUI only (SFP tcode) |

Check if the new AFF endpoint exists:
```
SAPRead(type="SFPF", name="<existing_form>")   → 200 = AFF available, use SAPWrite SFPF
```
If 404, fall back to Step 4b (SFP GUI) for the classic approach.

---

#### AFF-Based Form Creation (SFPF type — preferred when available)

The AFF form object stores only metadata JSON in its `source/main`. The actual XDP layout is
uploaded separately via a stateful ADT session after the object is created.

**Step 1 — Create the form metadata object:**
```
SAPWrite(
  action="create",
  type="SFPF",
  name="<Z...>_AF_<NAME>",
  package="<PKG>",
  transport="<TR>",
  description="<description>",
  source=JSON.stringify({
    formatVersion: "1",
    header: { description: "<description>", originalLanguage: "en" },
    generalInformation: {}
  })
)
```

**Step 2 — Write the XDP layout** (via direct ADT stateful session POST/PUT):

The XDP template is an XML document (`application/vnd.adobe.xdp+xml`) uploaded via:
```
POST  <form_url>?_action=LOCK&accessMode=MODIFY   → get lockHandle
PUT   <form_url>?_action=upload&lockHandle=<h>&corrNr=<tr>   → upload XDP (try multipart/form-data or octet-stream)
DELETE <form_url>?lockHandle=<h>&corrNr=<tr>       → unlock
```

**CRITICAL — Stale lock pitfall:** If any session terminates without unlocking (e.g. error in
PUT), the SAP ENQUEUE lock persists and blocks all further edits. Solution: run **SM12** in SAP
GUI, find the lock for the object name, delete it. Then retry from Step 2.

The `SAPWrite(action="update", type="SFPF")` call handles the lock/unlock cycle correctly when
the `formobjects` unlock fix is in `server-driven.ts` (DELETE with corrNr, not _action=UNLOCK).

**Step 3 — Activate:**
```
SAPActivate(action="activate", objects=[{type:"SFPF", name:"<Z...>_AF_<NAME>"}])
```

---

#### XDP Template Structure

The XDP must follow XFA 3.3 schema. Key structural rules for ARC-1-generated forms:

```xml
<?xml version="1.0" encoding="utf-8"?>
<?xfa generator="AdobeLiveCycleDesigner_V11.0.9.20240701.1.52_SAP" APIVersion="3.6.24183.0"?>
<xdp:xdp xmlns:xdp="http://ns.adobe.com/xdp/">
  <template xmlns="http://www.xfa.org/schema/xfa-template/3.3/">
    <subform layout="tb" locale="en_US" name="data" restoreState="auto">
      <pageSet>
        <pageArea id="Page1" name="Page1">
          <contentArea h="277mm" w="190mm" x="10mm" y="10mm"/>
          <medium long="297mm" short="210mm" stock="a4"/>
        </pageArea>
      </pageSet>
      <!-- ALL content subforms go here, inside the root data subform -->
      <!-- Page-breaking tables MUST use layout="table" with occur min=0, max=-1 -->
      <!-- Flowed subforms: layout="tb" or layout="lr-tb" -->
    </subform>
  </template>
  <config xmlns="http://www.xfa.org/schema/xci/3.0/">
    <agent name="designer"><destination>pdf</destination></agent>
  </config>
  <!-- Data description for binding — maps ABAP parameter names to XFA nodes -->
  <xfa:datasets xmlns:xfa="http://www.xfa.org/schema/xfa-data/1.0/">
    <xfa:data xfa:dataNode="dataGroup"/>
    <dd:dataDescription xmlns:dd="http://ns.adobe.com/data-description/" dd:name="data">
      <data>
        <IS_HEADER>
          <FIELD1/><FIELD2/>...
        </IS_HEADER>
        <IT_ITEMS dd:minOccur="0">
          <DATA dd:maxOccur="-1">
            <COL1/><COL2/>...
          </DATA>
        </IT_ITEMS>
      </data>
    </dd:dataDescription>
  </xfa:datasets>
</xdp:xdp>
```

**Binding paths in XDP fields:**
- Structure field: `<bind match="dataRef" ref="$.IS_HEADER.FIELD_NAME"/>`
- Table column: `<bind match="dataRef" ref="$.COL_NAME"/>` (inside a repeating subform bound to `$.IT_TABLE`)
- Table row subform: `<bind match="dataRef" ref="$.DATA[*]"/>`

**Page-break table pattern (allow page break = ON):**
```xml
<subform layout="table" name="sf_items" w="190mm" occur="*">
  <bind match="dataRef" ref="$.IT_ITEMS"/>
  <subform id="ovfl_leader" layout="row" name="ovfl_leader" w="190mm">
    <!-- header columns as <draw> elements -->
    <assist role="TH"/>
    <occur max="-1"/>
    <bind match="none"/>
  </subform>
  <subform layout="row" name="DATA_ROW" w="190mm">
    <!-- data columns as <field> elements -->
    <assist role="TR"/>
    <occur max="-1"/>
    <bind match="dataRef" ref="$.DATA[*]"/>
  </subform>
  <occur min="0"/>
  <keep intact="none"/>
  <overflow leader="ovfl_leader"/>
</subform>
```

**Flowed parent rule:** To make a subform flowed (`layout="tb"`), ALL its parent subforms must
also be flowed. A positioned subform inside a flowed parent breaks the flow and anchors at fixed
coordinates.

---

#### Interface for the SFPF AFF Form

The AFF SFPF form does **not** have a separate interface object (unlike the classic SFP approach).
The data binding is declared entirely inside the XDP `<xfa:datasets>` section. The ABAP print
program passes data via the generated FM call:

```abap
CALL FUNCTION lv_fm_name
  EXPORTING
    /1bcdwb/docparams = lv_docparams
    is_header         = ls_form_data-header   " name must match xfa:datasets IS_HEADER
    it_items          = ls_form_data-items    " name must match xfa:datasets IT_ITEMS
    it_brokers        = ls_form_data-brokers  " etc.
```

The parameter names in the ABAP call **must exactly match** the top-level node names in the XDP
`<dd:dataDescription>` section (case-insensitive on SAP side, but use uppercase to be safe).

---

#### Classic SFP Form (SFPF/5F old — no formobjects ADT endpoint)

If `SAPRead(type="SFPF")` returns 404, the system uses the classic SFP ADT path. Classic forms
require a **separate interface object (SFPI/5I)** created via SFP transaction in SAP GUI. The
full XFAC + XFON XML can be written programmatically (used by `abap-adt-app`):

| Object | Create POST endpoint | PUT Content-Type |
|---|---|---|
| XFAC (interface) | `/sap/bc/adt/fp/interfaces?corrNr=<tr>` | `application/vnd.sap.adt.fp.interfaces.v1+xml` |
| XFON (form layout) | `/sap/bc/adt/fp/forms?corrNr=<tr>` | `application/vnd.sap.adt.fp.forms.v1+xml` |

Create body for XFAC:
```xml
<?xml version="1.0" encoding="UTF-8"?>
<sfpi:interface xmlns:sfpi="http://www.sap.com/adt/fp/interfaces"
    xmlns:adtcore="http://www.sap.com/adt/core"
    adtcore:name="ZSD005_IF_LOADING_INVOICE"
    adtcore:type="SFPI/IF"
    adtcore:description="<desc>"
    adtcore:masterLanguage="EN">
  <adtcore:packageRef adtcore:name="<PKG>"/>
</sfpi:interface>
```

Create body for XFON (must reference the interface name):
```xml
<?xml version="1.0" encoding="UTF-8"?>
<sfpf:form xmlns:sfpf="http://www.sap.com/adt/fp/forms"
    xmlns:adtcore="http://www.sap.com/adt/core"
    adtcore:name="ZSD005_AF_LOADING_INVOICE"
    adtcore:type="SFPF/F"
    adtcore:description="<desc>"
    adtcore:masterLanguage="EN">
  <adtcore:packageRef adtcore:name="<PKG>"/>
  <sfpf:interfaceName>ZSD005_IF_LOADING_INVOICE</sfpf:interfaceName>
</sfpf:form>
```

The full XFON PUT body is the complete `<asx:abap>` XML with a base64-encoded XDP in the
`<LAYOUT>` element, generated by `generateFormXml()` in `adobeFormService.ts`.

> **Note:** `/sap/bc/adt/fp/interfaces` and `/sap/bc/adt/fp/forms` may return 404 on systems
> that have migrated to the AFF-based `formobjects` endpoint. Always probe first.

### 4a. ABAP Interface Structure Definition (SE11)

```abap
"! Print structure for <FORM_NAME> Adobe Form
@EndUserText.label: '<Form Description> Print Structure'
define structure Z<PACKAGE_NAME>_S_<MEANINGFUL_NAME> {

  " ── Header / Barcode Fields ──────────────────────────────────────
  " SSCC barcode data (built in print program as '00' + huident+2(18))
  sscc_barkod    : char20;
  " SSCC barcode human readable text (built as '(00)' + huident+2(18))
  sscc_text      : char24;
  " Handling unit identifier (transport unit number)
  tasima_birimi  : char30;

  " ── Document Info Fields ─────────────────────────────────────────
  " Print date and time formatted as DD.MM.YYYY/HH:MM:SS
  etktyrttrh     : char20;
  " Plant code and name concatenated as PLANT/PLANTNAME
  plant          : char60;
  " Supplier name from inbound delivery
  supplier       : char80;
  " Total pallet count in delivery
  plt_syc        : char10;

  " ── Material / Batch Fields ──────────────────────────────────────
  " SKU code and description concatenated as MATNR/MAKTX
  sku_kod        : char120;
  " Batch number
  batch          : char10;
  " Shelf life expiration date (raw DATS for formatting in layout)
  skt            : dats;
  " Manufacturing date and time formatted as DD.MM.YYYY/HH:MM:SS
  urtm_trh       : char20;

  " ── GS1 Composite Barcode Fields ─────────────────────────────────
  " GS1-128 barcode data: (01)GTIN+(15)YYMMDD+(10)BATCH
  mlzm_batch_brcd : char80;
  " GS1-128 human readable text version
  mlzm_btch_text  : char80;

  " ── Quantity Fields ──────────────────────────────────────────────
  " Total quantity of items in handling unit
  miktar         : /scwm/de_quantity;
  " Unit of measure
  meins          : meins;

}
```

---

### 4b. Adobe Form Interface Definition (SFP → Interface Tab)

Form interface below is an example, you need to define a form interface according to the user inputs.

Define the form interface in transaction `SFP` under the **Interface** tab:

```
Transaction: SFP
→ Enter form name: <ZFORM_NAME>
→ Choose: Interface
→ Click Change

Import Parameters:
  Parameter Name : IS_PRINT
  Type           : Z<PACKAGE_NAME>_S_<MEANINGFUL_NAME>       ← your print structure
  Pass by        : Reference
  Optional       : unchecked

" Add table parameter only if form has line item section:
Tables Parameters:
  Parameter Name : IT_ITEMS
  Type           : Z<PACKAGE_NAME>_T_<MEANINGFUL_NAME>       ← table type of line item structure
```

---

### 4c. Adobe Form Layout Design (SFP → Layout Tab)

Form layout below is an example, you need to define a form layout according to the user inputs.

Open the layout in Adobe LiveCycle Designer from transaction `SFP`:

When generating the subform hierarchy below, the structure MUST directly correspond 
to the IMAGE LAYOUT MAP produced in Step 1f. Each section in the map becomes one 
positioned subform. The order of subforms in the hierarchy reflects their visual 
position on the page (top-to-bottom, left-to-right). If a section was detected in 
the image but has no matching field in the print structure, create the subform with 
a placeholder TextField and add comment: `" TODO: field not found in structure — verify with developer`.

> On-Premise only: LiveCycle Designer launches embedded from SAP GUI via SFP.
> BTP: Open LiveCycle Designer standalone on your local PC, 
> design the XDP layout file independently, then upload via ADT or SAP Forms Service by Adobe.

```
Transaction: SFP
→ Enter form name: <ZFORM_NAME>
→ Choose: Layout
→ Click Change
→ LiveCycle Designer opens
```

#### Master Page Setup

```
Hierarchy Panel:
└── MasterPages
    └── MasterPage1
        ├── Header subform (positioned)
        │   ├── ImageField: company_logo
        │   │   → Object: Image → Static → embed via SE78
        │   └── TextField: form_title
        │       → Value: "MAL KABUL ETİKETİ"
        │       → Font: Arial Bold 14pt
        └── Footer subform (positioned)
            └── TextField: page_info
                → Binding: "Sayfa " & $record.pageNum & "/" & $record.pageCount
                → Font: Arial Regular 8pt
```

#### Body Page — Subform Hierarchy

```
Hierarchy Panel:
└── form1 (root)
    └── BodyPage1
        └── ContentArea
            ├── subform_sscc (positioned)
            │   ├── Barcode: sscc_barcode
            │   │   → Type: GS1-128
            │   │   → Binding: $record.IS_PRINT.SSCC_BARKOD
            │   │   → Module Width: 0.25mm, Height: 15mm
            │   └── TextField: sscc_text
            │       → Binding: $record.IS_PRINT.SSCC_TEXT
            │       → Font: Arial Regular 8pt, Center aligned
            │
            ├── subform_doc_info (positioned)
            │   ├── TextField: plant_label     → Value: "Plant:"
            │   ├── TextField: plant_value     → Binding: $record.IS_PRINT.PLANT
            │   ├── TextField: supplier_label  → Value: "Tedarikçi:"
            │   ├── TextField: supplier_value  → Binding: $record.IS_PRINT.SUPPLIER
            │   ├── TextField: date_label      → Value: "Tarih:"
            │   └── TextField: date_value      → Binding: $record.IS_PRINT.ETKTYRTTRH
            │
            ├── subform_material (positioned)
            │   ├── TextField: sku_label       → Value: "SKU:"
            │   ├── TextField: sku_value       → Binding: $record.IS_PRINT.SKU_KOD
            │   ├── TextField: batch_label     → Value: "Parti:"
            │   ├── TextField: batch_value     → Binding: $record.IS_PRINT.BATCH
            │   ├── TextField: skt_label       → Value: "SKT:"
            │   ├── TextField: skt_value       → Binding: $record.IS_PRINT.SKT
            │   │   → Format: Date → DD.MM.YYYY
            │   ├── TextField: mfg_label       → Value: "Üretim Tarihi:"
            │   └── TextField: mfg_value       → Binding: $record.IS_PRINT.URTM_TRH
            │
            ├── subform_gs1_barcode (positioned)
            │   ├── Barcode: gs1_barcode
            │   │   → Type: GS1-128
            │   │   → Binding: $record.IS_PRINT.MLZM_BATCH_BRCD
            │   │   → Module Width: 0.25mm, Height: 15mm
            │   └── TextField: gs1_text
            │       → Binding: $record.IS_PRINT.MLZM_BTCH_TEXT
            │       → Font: Arial Regular 7pt, Center aligned
            │
            └── subform_quantity (positioned)
                ├── TextField: qty_label       → Value: "Miktar:"
                ├── TextField: qty_value       → Binding: $record.IS_PRINT.MIKTAR
                ├── TextField: uom_value       → Binding: $record.IS_PRINT.MEINS
                ├── TextField: pallet_label    → Value: "Palet Sayısı:"
                └── TextField: pallet_value   → Binding: $record.IS_PRINT.PLT_SYC
```

---

### 4d. Print Program / Function Module (ABAP Calling Code)

Function module below is an example, you need to define a print program / function module according to the user inputs.

```abap
FUNCTION <zo_form_print_function>.
*"----------------------------------------------------------------------
*"*"Local Interface:
*"  IMPORTING
*"     REFERENCE(IS_PRINT) TYPE  Z<PACKAGE_NAME>_S_<MEANINGFUL_NAME>
*"----------------------------------------------------------------------

  DATA: lv_formname     TYPE fpname VALUE '<ZFORM_NAME>',
        lv_funcname     TYPE funcname,
        ls_outputparams TYPE sfpoutputparams,
        ls_docparams    TYPE sfpdocparams.

  " ── Guard: skip if no data ────────────────────────────────────────
  CHECK is_print IS NOT INITIAL.

  " ── Test frame compatibility ──────────────────────────────────────
  " Needed when testing form directly from SFP or SE38 test frame
  IF sy-cprog EQ 'RS_TESTFRAME_CALL'.
    sy-cprog = sy-repid.
  ENDIF.

  " ── Resolve Adobe Form function module name ───────────────────────
  CALL FUNCTION 'FP_FUNCTION_MODULE_NAME'
    EXPORTING
      i_name     = lv_formname
    IMPORTING
      e_funcname = lv_funcname.

  " ── Configure output parameters ──────────────────────────────────
  ls_outputparams-nodialog = abap_true.   " No print dialog
  ls_outputparams-reqimm   = abap_true.   " Immediate spool request
  ls_outputparams-dest     = 'LP01'.      " Default printer destination

  " ── Open print job ────────────────────────────────────────────────
  CALL FUNCTION 'FP_JOB_OPEN'
    CHANGING
      ie_outputparams = ls_outputparams
    EXCEPTIONS
      cancel          = 1
      usage_error     = 2
      system_error    = 3
      internal_error  = 4
      OTHERS          = 5.

  IF sy-subrc <> 0.
    " Handle error — log or raise exception as needed
    RETURN.
  ENDIF.

  " ── Call generated Adobe Form function module ─────────────────────
  CALL FUNCTION lv_funcname
    EXPORTING
      /1bcdwb/docparams = ls_docparams
      is_print          = is_print
    EXCEPTIONS
      usage_error       = 1
      system_error      = 2
      internal_error    = 3
      OTHERS            = 4.

  IF sy-subrc <> 0.
    " Handle error — log or raise exception as needed
  ENDIF.

  " ── Close print job ───────────────────────────────────────────────
  CALL FUNCTION 'FP_JOB_CLOSE'
    EXCEPTIONS
      usage_error    = 1
      system_error   = 2
      internal_error = 3
      OTHERS         = 4.

  IF sy-subrc <> 0.
    " Handle error — log or raise exception as needed
  ENDIF.

ENDFUNCTION.
```

---

### 4e. Checklist Before Activating

```
□ Structure Z<PACKAGE_NAME>_S_<MEANINGFUL_NAME> activated in SE11
□ Table type Z<PACKAGE_NAME>_T_<MEANINGFUL_NAME> activated in SE11 (if line items used)
□ Form interface saved and activated in SFP
□ All interface parameters match calling ABAP code exactly
□ Layout saved in SFP — all subforms have correct binding paths
□ Layout structure visually verified against user-provided image (if image was provided in Step 1f)
□ All sections detected in IMAGE LAYOUT MAP have corresponding subforms in layout
□ No sections from image were silently dropped or merged without user confirmation
□ Barcode objects have correct type (GS1-128 / DataMatrix / QR / Code128)
□ GS1 composite string built correctly in print program before form call
□ Date fields use correct XFA format mask (DD.MM.YYYY)
□ Currency/quantity fields have companion unit field bound in layout
□ Static images registered in SE78 if embedded in layout
□ FP_JOB_OPEN → Form FM call → FP_JOB_CLOSE sequence verified
□ RS_TESTFRAME_CALL check present in print program
□ Form tested in SFP with test data before transport
□ Spool output verified in SP01 after first print
```

### Naming Conventions

- **Form Layout name**: `Z<PACKAGE_NAME>_AF_<MEANINGFUL_NAME>` 
  (e.g., `ZSD004_AF_INVOICE`, `ZMM003_AF_GOODS_RECEIPT`, `ZEWM002_AF_MIX_PALLET`)
- **Form Interface name**: `Z<PACKAGE_NAME>_IF_<MEANINGFUL_NAME>` 
  (e.g., `ZSD005_IF_INVOICE`, `ZMM006_IF_GOODS_RECEIPT`, `ZEWM007_IF_MIX_PALLET`)
- **Print structure**: `Z<PACKAGE_NAME>_S_<MEANINGFUL_NAME>_PRNT` 
  (e.g., `ZSD001_S_INVOICE_PRNT`, `ZMM002_S_GOODS_RECEIPT_PRNT`)
- **Table type for line items**: `Z<PACKAGE_NAME>_T_<MEANINGFUL_NAME>_PRNT` 
  (e.g., `ZSD013_T_INVOICE_ITEMS_PRNT`, `ZMM012_T_GOODS_RECEIPT_ITEMS_PRNT`)
- **Print function module**: `Z<PACKAGE_NAME>_<MEANINGFUL_NAME>_PRINT` 
  (e.g., `ZSD010_INVOICE_PRINT`, `ZMM009_GOODS_RECEIPT_PRINT`)
- **Subform names in layout**: `sf_<section_name>` in snake_case 
  (e.g., `sf_header`, `sf_barcode_sscc`, `sf_line_items`, `sf_totals`)
- **Field names in layout**: `<section>_<field>` in snake_case 
  (e.g., `header_plant`, `barcode_sscc_value`, `item_quantity`)
- **Import parameter**: `IS_PRINT` for single structure, `IT_ITEMS` for line item table
- **Module prefix mapping**:

| SAP Module | Prefix |
|---|---|
| Sales & Distribution | `ZSD` |
| Materials Management | `ZMM` |
| Extended Warehouse Management | `ZEWM` |
| Finance | `ZFI` |
| Production Planning | `ZPP` |
| Quality Management | `ZQM` |
| Human Resources | `ZHR` |


## Error Handling

### Common Issues and Fixes

| Error | Cause | Fix |
|---|---|---|
| `FP_JOB_OPEN` fails with `cancel = 1` | User cancelled print dialog — `nodialog` not set | Set `ls_outputparams-nodialog = abap_true` before `FP_JOB_OPEN` |
| `FP_FUNCTION_MODULE_NAME` returns empty `e_funcname` | Form name wrong or form not activated in SFP | Verify form name spelling, activate form in SFP, check form is in correct client |
| Form prints blank / empty output | Interface parameters not passed correctly to generated FM — parameter name mismatch | Check that parameter name in ABAP call (`is_print`) exactly matches interface parameter name defined in SFP interface tab |
| Barcode not rendering | Wrong barcode type selected in LiveCycle Designer or data string format incorrect | Verify barcode object type (GS1-128 vs Code128), check GS1 composite string format in print program, verify FNC1 character handling |
| `usage_error` on generated FM call | Form interface mismatch — structure passed doesn't match interface definition | Compare structure type in ABAP call vs structure type defined in SFP interface — they must be identical |
| Layout binding shows `#` or empty | XFA binding path incorrect — field name or structure name misspelled | Check binding path in LiveCycle Designer Object panel — must match exactly `$record.IS_PRINT.<FIELDNAME>` |
| Activation error on form | Layout references field not in interface or interface has syntax error | Read SFP activation log, fix mismatched field names between interface and layout |
| Form name not found in SFP | Wrong naming convention used — form not following `Z<PACKAGE_NAME>_AF_<MEANINGFUL_NAME>` pattern | Check form exists in SFP with correct name, verify namespace prefix is `Z` not `/` |
| Interface name not found in SFP | Interface named incorrectly — must follow `Z<PACKAGE_NAME>_IF_<MEANINGFUL_NAME>` pattern | Recreate interface with correct naming convention — interface and form names must share same suffix |
| Print structure not found in SE11 | Structure `Z<PACKAGE_NAME>_S_<MEANINGFUL_NAME>_PRNT` not activated | Activate structure in SE11 before defining form interface in SFP |
| `RS_TESTFRAME_CALL` check missing | Testing form directly from SFP throws `sy-cprog` related error | Add `IF sy-cprog EQ 'RS_TESTFRAME_CALL'. sy-cprog = sy-repid. ENDIF.` before `FP_JOB_OPEN` |
| Spool request created but no output | `reqimm = abap_true` not set — spool request created but not released for immediate print | Set `ls_outputparams-reqimm = abap_true` before `FP_JOB_OPEN` |
| Static image not showing in layout | Image not registered in SE78 or wrong image type referenced | Register image in SE78 (Graphics Management), set correct `image type` in LiveCycle Designer image object |
| Line item table not repeating | Subform `occur` settings not configured for dynamic repetition | Set subform minimum occurrence = 0, maximum = -1 (unlimited) in LiveCycle Designer Object → Subform tab |
| Date field showing raw DATS format | Date field bound without format mask in layout | Set format mask `DD.MM.YYYY` in LiveCycle Designer Object → Format → Date/Time Pattern |
| Form prints to wrong printer | Hardcoded `LP01` destination doesn't match environment | Make printer destination configurable via parameter or customizing table instead of hardcoding `LP01` |
| Image sections missing in layout | IMAGE LAYOUT MAP produced in Step 1f was not fully translated to subforms | Cross-check every section in the layout map against the generated subform hierarchy — add any missing subforms |
| Unresolved image field left as placeholder | Field label from image was not matched to structure field and developer was not asked | List all [UNRESOLVED] fields from Step 1f and ask user to map them before activating |
| Layout does not match image proportions | Subforms placed without reference to image position percentages | Revisit Step 1f section extraction — use width % and position from image as guide for subform coordinates in LiveCycle Designer |

## Notes

### BTP vs On-Premise Differences

- **BTP (S/4HANA Cloud Public Edition)**:
  - Adobe Forms are managed via the **SAP Forms Service by Adobe** application on BTP — not via transaction `SFP` in SAP GUI
  - Form layout is designed in **standalone Adobe LiveCycle Designer** installed locally on your PC — not embedded in SAP GUI as in on-premise
  - LiveCycle Designer must be downloaded and installed separately — it is not bundled with SAP GUI for BTP cloud systems
  - Form interface and layout are uploaded/managed through the **SAP Forms Service by Adobe** BTP app or via ADT
  - To upload via ADT: use the ABAP Development Tools Forms perspective — right-click project → New → Form, then open layout in standalone LiveCycle Designer,
    design and save the XDP file, then import back via ADT Forms perspective
  - To upload via SAP Forms Service by Adobe app: open the BTP app, 
    create new form object, upload the XDP layout file directly
  - Naming conventions `Z<PACKAGE_NAME>_AF_<MEANINGFUL_NAME>` and `Z<PACKAGE_NAME>_IF_<MEANINGFUL_NAME>` still apply
  - Print program must use released APIs only — `FP_JOB_OPEN`, `FP_JOB_CLOSE`, `FP_FUNCTION_MODULE_NAME` are released for cloud use
  - ABAP Cloud syntax applies — no classic ABAP statements in print programs
  - Printer destination configuration is done via BTP Output Management service instead of SAP GUI spool configuration
  - Testing the form output requires BTP Output Management or download as PDF — no direct SP01 spool check

- **On-Premise (S/4HANA or ECC)**:
  - Adobe Forms designed directly inside SAP GUI via transaction `SFP` — LiveCycle Designer launches embedded from within SAP GUI
  - Full `SFP` transaction available for both interface and layout design in one place
  - Classic ABAP allowed in print programs — no cloud API restrictions
  - Spool output verified directly in `SP01`
  - Printer destination configured via `SPAD` transaction
  - `SE78` used for static image registration (logos, graphics) in form layout
  - Testing directly available from SFP test frame — `RS_TESTFRAME_CALL` check needed in print program

### What This Skill Does NOT Do

- **No Smart Forms**: Smart Forms use a completely different tree-based layout editor in transaction `SMARTFORMS` and do not use XFA or LiveCycle Designer
- **No SAPscript**: SAPscript uses transaction `SE71` and has no relation to Adobe XFA architecture
- **No Output Management configuration**: This skill generates the form interface, layout, 
  and print program only — BTP Output Management service configuration, output types in `NACE`, 
  and PPF action configuration are outside the scope of this skill
- **No barcode label design for physical printers**: This skill targets PDF output via Adobe Forms — 
  for ZPL/EPL barcode label printing to Zebra or similar industrial printers, 
  a separate direct printing approach is needed
- **No interactive/fillable PDF forms**: This skill generates print-only Adobe Forms — 
  for interactive PDF forms with user input fields, Adobe Forms Interactive scenario 
  requires a different configuration and is not covered here
- **No Adobe Sign integration**: Digital signature workflow via Adobe Sign is a separate 
  BTP service integration not covered by this skill
- **No image-to-pixel-perfect reproduction**: When an image is provided, this skill 
  replicates the logical structure, section grouping, field placement, and binding — 
  exact millimeter positioning, precise font point sizes, and color values must still 
  be fine-tuned manually in Adobe LiveCycle Designer after the initial layout is generated
- **Unnamed boxes are detected and flagged**: If the image contains boxes with no visible 
  field name, ImageAnalyze marks them as unresolved — user must provide ABAP field names 
  for all unresolved sections before generation proceeds
- **No migration from Smart Forms to Adobe Forms**: Converting existing Smart Forms 
  to Adobe Forms requires manual redesign — no automated migration is supported

### When to Use This Skill

- When a new custom print output is required and standard SAP forms do not meet 
  the business layout or data requirements
- When the form requires GS1 barcode standards (SSCC, GS1-128, DataMatrix) 
  that standard SAP output types cannot produce
- When the business needs a label format (goods receipt label, pallet label, 
  shipping label) with precise positioning of barcodes, logos, and data fields
- When an existing Smart Form or SAPscript needs to be replaced with a modern 
  Adobe Form for better PDF quality, barcode support, or BTP compatibility
- When the print program already exists and only the form interface and layout 
  need to be designed or redesigned
- When the user provides a sketch, image, or screenshot of the desired form layout 
  — use Step 1f image analysis to extract layout requirements before proceeding
- When the business team has designed the form visually in Excel or PowerPoint and 
  needs it translated into a working Adobe Form — image analysis in Step 1f extracts 
  the full layout specification automatically from the visual design
- When an existing printed form (physical label, invoice, delivery note) needs to be 
  digitized as an Adobe Form — photograph or scan the existing form and provide as 
  image input for exact replication
- NOT for simple list reports or ALV outputs — if analysis in Step 2 finds that 
  the output is purely tabular data with no special formatting, barcodes, or 
  positioning requirements, warn the user: *"This output may be better served 
  by an ALV report or standard output type. Consider whether an Adobe Form 
  adds value here over a simpler approach."*
- NOT for high-volume transactional printing where performance is critical — 
  Adobe Forms have higher rendering overhead than SAPscript; for very high 
  volume batch printing, evaluate performance implications before choosing 
  Adobe Forms
- NOT when the target system does not have Adobe Document Services (ADS) 
  configured — Adobe Forms require ADS to be active and reachable; 
  verify ADS connectivity via transaction `SF_XDC_EXEC` before starting development
