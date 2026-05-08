/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { 
  Upload, 
  FileCode, 
  Table, 
  Plus, 
  Trash2, 
  AlertCircle, 
  CheckCircle2, 
  Copy, 
  ChevronRight,
  Loader2,
  X,
  Barcode,
  Download,
  ChevronDown,
  ChevronUp,
  ImageIcon,
  LayoutTemplate,
  Info
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { FormField, BindingInfo } from './types';
import { 
  analyzeFormScreenshot, 
  generateInterfaceXml, 
  generateFormXml, 
  parseAdtFields,
  findMatchingBinding,
  resolveFieldBindings
} from './services/geminiService';

export default function App() {
  const [screenshot, setScreenshot] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [detectedFields, setDetectedFields] = useState<FormField[]>([]);
  const [bindings, setBindings] = useState<BindingInfo[]>([
    { id: Math.random().toString(36).substr(2, 9), name: '', type: '', isTable: false, adtFields: '' }
  ]);
  const [interfaceName, setInterfaceName] = useState('');
  const [formLanguage, setFormLanguage] = useState('EN');
  const [interfaceXml, setInterfaceXml] = useState('');
  const [formXml, setFormXml] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'interface' | 'form'>('interface');
  const [copySuccess, setCopySuccess] = useState(false);
  const [isCodeExpanded, setIsCodeExpanded] = useState(false);
  const [version, setVersion] = useState<'v1.1.0' | 'v1.1.1' | 'v1.1.2' | 'v1.1.3' | 'v1.1.4'>('v1.1.4');
  const [isPreviewGenerated, setIsPreviewGenerated] = useState(false);
  const [showDownloadSection, setShowDownloadSection] = useState(false);
  const [manualBindings, setManualBindings] = useState<Record<string, string>>({});

  const mergedBindings = React.useMemo(() => {
    if (detectedFields.length === 0 && bindings.every(b => !b.name.trim())) return [];

    // 1. Collect all fields that are part of user-defined structures/tables
    const allUserDefinedFields = new Set<string>();
    bindings.forEach(b => {
      const adtFields = parseAdtFields(b.adtFields);
      adtFields.forEach(f => allUserDefinedFields.add(f.toUpperCase()));
    });

    // 2. Filter AI detected fields: keep only those NOT in user-defined structures
    const standaloneAiFields = detectedFields.filter(f => {
      return !allUserDefinedFields.has(f.name.toUpperCase());
    });

    // 3. Start with user bindings
    const result: FormField[] = bindings
      .filter(b => b.name.trim())
      .map(b => {
        const adtCols = parseAdtFields(b.adtFields);
        const aiMatch = detectedFields.find(df => df.name.toUpperCase() === b.name.toUpperCase());
        
        return {
          id: b.id,
          name: b.name,
          label: aiMatch?.label || b.name,
          type: b.isTable ? 'table' : (b.type || 'structure'),
          columns: adtCols.length > 0 ? adtCols : aiMatch?.columns,
          columnLabels: b.isTable ? aiMatch?.columnLabels : undefined
        } as FormField;
      });

    // 4. Add standalone AI fields that aren't already covered by user bindings (by name)
    standaloneAiFields.forEach(f => {
      if (!result.some(r => r.name.toUpperCase() === f.name.toUpperCase())) {
        result.push(f);
      }
    });

    return result;
  }, [detectedFields, bindings]);

  // Reset state when version changes
  useEffect(() => {
    setScreenshot(null);
    setDetectedFields([]);
    setBindings([{ id: Math.random().toString(36).substr(2, 9), name: '', type: '', isTable: false, adtFields: '' }]);
    setInterfaceName('');
    setFormLanguage('EN');
    setInterfaceXml('');
    setFormXml('');
    setError(null);
    setActiveTab('interface');
    setIsCodeExpanded(false);
  }, [version]);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const downloadXml = (content: string, filename: string) => {
    if (!content) return;
    const blob = new Blob([content], { type: 'text/xml' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Use a helper to compress the image if it's large
    const compressImage = (base64: string): Promise<string> => {
      return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          let width = img.width;
          let height = img.height;
          
          // Max dimension 2000px
          const maxDim = 2000;
          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = (height / width) * maxDim;
              width = maxDim;
            } else {
              width = (width / height) * maxDim;
              height = maxDim;
            }
          }
          
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx?.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', 0.85)); // Convert to JPEG with good quality
        };
        img.src = base64;
      });
    };

    const reader = new FileReader();
    reader.onload = async (event) => {
      let base64 = event.target?.result as string;
      setScreenshot(base64);
      setIsAnalyzing(true);
      setError(null);

      try {
        // Compress if it might be large
        if (base64.length > 1024 * 1024) {
          base64 = await compressImage(base64);
        }

        const fields = await analyzeFormScreenshot(base64);
        
        // Validation logic
        const layoutTables = fields.filter(f => f.type === 'table');
        const bindingTables = bindings.filter(b => b.isTable && b.name && b.type);
        const nonTableBindings = bindings.filter(b => !b.isTable);

        if (layoutTables.length > bindingTables.length) {
          setError(`${layoutTables.length} tables detected but some are missing in the binding information. Please provide them.`);
        }

        // Smarter mapping: Match detected fields to ADT fields based on name/label similarity
        const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
        
        let tableIndex = 0;
        const mappedFields = fields.map(f => {
          const baseField = { ...f, id: f.id || Math.random().toString(36).substr(2, 9) };
          if (baseField.type === 'table') {
            const tBinding = bindingTables[tableIndex++];
            if (tBinding) {
              const tableAdtFields = parseAdtFields(tBinding.adtFields);
              return { 
                ...baseField, 
                name: tBinding.name,
                columns: tableAdtFields.length > 0 ? tableAdtFields : baseField.columns
              };
            }
            return baseField;
          } else {
            // Try to find a match in ANY non-table binding's ADT fields
            let matchedAdtName = '';
            for (const b of nonTableBindings) {
              const adtFields = parseAdtFields(b.adtFields);
              const match = adtFields.find(adt => {
                const nAdt = normalize(adt);
                const nLabel = normalize(baseField.label);
                const nName = normalize(baseField.name);
                // Check for exact match or inclusion
                return nAdt === nLabel || nAdt === nName || nLabel.includes(nAdt) || nAdt.includes(nLabel);
              });
              if (match) {
                matchedAdtName = match;
                break;
              }
            }
            return { ...baseField, name: matchedAdtName || baseField.name };
          }
        });

        setDetectedFields(mappedFields);
      } catch (err: any) {
        console.error("Screenshot analysis error:", err);
        const isBusy = err instanceof Error && (err.message.includes('503') || err.message.includes('high demand'));
        if (isBusy) {
          setError("The AI model is currently under high demand. I've attempted automatic retries, but it's still busy. Please wait a few seconds and try uploading again.");
        } else {
          setError(`Analysis Error: ${err instanceof Error ? err.message : "Unexpected error"}`);
        }
      } finally {
        setIsAnalyzing(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const addBinding = () => {
    setBindings([...bindings, { id: Math.random().toString(36).substr(2, 9), name: '', type: '', isTable: false, adtFields: '' }]);
  };

  const removeBinding = (id: string) => {
    setBindings(bindings.filter(b => b.id !== id));
  };

  const updateBinding = (id: string, field: keyof BindingInfo, value: any) => {
    setBindings(bindings.map(b => b.id === id ? { ...b, [field]: value } : b));
  };

  const updateDetectedField = (id: number, updates: Partial<FormField>) => {
    setDetectedFields(prev => prev.map((f, i) => i === id ? { ...f, ...updates } : f));
  };

  const handleCreatePreview = () => {
    if (detectedFields.length === 0) {
      setError("Please upload and analyze a screenshot first.");
      return;
    }
    if (!interfaceName) {
      setError("Please provide an Interface Name.");
      return;
    }

    // Validation: Check if all tables in layout have matching binding info
    const layoutTables = detectedFields.filter(f => f.type === 'table');
    const bindingTables = bindings.filter(b => b.isTable && b.name && b.type);

    if (layoutTables.length > bindingTables.length) {
      setError(`${layoutTables.length} tables detected but some are missing in the binding information. Please provide them.`);
      return;
    }

    setError(null);
    setIsPreviewGenerated(true);
    setShowDownloadSection(false); // Reset download section if preview is recreated

    // Scroll to preview
    setTimeout(() => {
      const el = document.getElementById('layout-preview');
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    }, 100);
  };

  const handleFinalizeGeneration = () => {
    // Check if any binding is empty
    const emptyBindings = bindings.filter(b => !b.name || !b.type);
    if (emptyBindings.length > 0) {
      setError("Please fill in all binding information fields before final generation.");
      return;
    }

    setError(null);
    const iXml = generateInterfaceXml(bindings);
    const fXml = generateFormXml(detectedFields, bindings, interfaceName, formLanguage, version, manualBindings);
    setInterfaceXml(iXml);
    setFormXml(fXml);
    setShowDownloadSection(true);

    // Scroll to download section
    setTimeout(() => {
      const el = document.getElementById('download-section');
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    }, 100);
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopySuccess(true);
    setTimeout(() => setCopySuccess(false), 2000);
  };

  const getFieldIcon = (type: string) => {
    switch (type) {
      case 'table': return <Table className="w-5 h-5" />;
      case 'barcode': return <Barcode className="w-5 h-5" />;
      case 'title': return <LayoutTemplate className="w-5 h-5" />;
      default: return <FileCode className="w-5 h-5" />;
    }
  };

  const getIconBg = (type: string) => {
    switch (type) {
      case 'table': return 'bg-purple-100 text-purple-600';
      case 'barcode': return 'bg-orange-100 text-orange-600';
      case 'title': return 'bg-emerald-100 text-emerald-600';
      default: return 'bg-blue-100 text-blue-600';
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-[#1A1A1A] font-sans selection:bg-[#0070F3] selection:text-white">
      {/* Header */}
      <header className="bg-white border-b border-[#E5E5E5] sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="bg-[#0070F3] p-2 rounded-lg">
              <FileCode className="text-white w-6 h-6" />
            </div>
            <h1 className="text-xl font-semibold tracking-tight">SAP Adobe Form XML Generator</h1>
          </div>
          <div className="flex items-center gap-4">
            <div className="relative">
              <select 
                value={version}
                onChange={(e) => setVersion(e.target.value as any)}
                className="appearance-none bg-[#F8F9FA] border border-[#E5E5E5] rounded-lg px-4 py-2 pr-10 text-sm font-bold text-[#0070F3] focus:ring-2 focus:ring-[#0070F3] focus:border-transparent outline-none cursor-pointer hover:bg-[#0070F3]/5 transition-all"
              >
                <option value="v1.1.0">v1.1.0</option>
                <option value="v1.1.1">v1.1.1</option>
                <option value="v1.1.2">v1.1.2</option>
                <option value="v1.1.3">v1.1.3</option>
                <option value="v1.1.4">v1.1.4</option>
              </select>
              <ChevronDown className="w-4 h-4 text-[#0070F3] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-10 space-y-12">
        {/* Version Information Banner */}
        <div className="bg-[#0070F3]/5 border border-[#0070F3]/20 rounded-xl p-4 flex gap-3 text-sm text-[#333333] items-start">
          <Info className="w-5 h-5 text-[#0070F3] shrink-0 mt-0.5" />
          <div>
            <span className="font-bold text-[#0070F3] mr-2">Version {version}:</span>
            {version === 'v1.1.0' && 'Standard layout generator with default field widths (60mm/90mm) and basic ADT processing.'}
            {version === 'v1.1.1' && 'Adds support for custom table column labels detected from the visual mockup.'}
            {version === 'v1.1.2' && 'Improves internal sorting and visual alignment matching for table columns.'}
            {version === 'v1.1.3' && 'Introduces Dynamic Width Calculation based on row grouping to prevent horizontal fields from wrapping to the next line.'}
            {version === 'v1.1.4' && 'Implements strict ADT inclusion (prevents generating visual elements for unused ADT fields) and changes input captions to top-aligned.'}
          </div>
        </div>

        {/* Section 1: Binding Information */}
        <section className="space-y-6">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-[#0070F3]/10 flex items-center justify-center text-[#0070F3] font-bold text-sm">1</div>
            <h2 className="text-2xl font-bold tracking-tight">Binding Information</h2>
          </div>

          <div className="bg-white border border-[#E5E5E5] rounded-2xl p-8 shadow-sm space-y-8">
            {/* Interface Name & Language Input */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              <div className="space-y-2">
                <label className="text-sm font-bold text-[#666666] uppercase tracking-wider">Interface Name</label>
                <input 
                  type="text" 
                  placeholder="e.g. ZAE_IF_AI_PO_TEST2"
                  value={interfaceName}
                  onChange={(e) => setInterfaceName(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ''))}
                  className="w-full bg-[#F8F9FA] border border-[#E5E5E5] rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-[#0070F3] focus:border-transparent transition-all outline-none font-mono"
                />
                <p className="text-xs text-[#666666]">This name must match the Interface you uploaded to SAP.</p>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-bold text-[#666666] uppercase tracking-wider">Form Language</label>
                <input 
                  type="text" 
                  placeholder="e.g. EN or TR"
                  value={formLanguage}
                  onChange={(e) => setFormLanguage(e.target.value.toUpperCase().slice(0, 2))}
                  className="w-full bg-[#F8F9FA] border border-[#E5E5E5] rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-[#0070F3] focus:border-transparent transition-all outline-none font-mono"
                />
                <p className="text-xs text-[#666666]">Original language of the layout (e.g., EN, TR, DE).</p>
              </div>
            </div>

            <div className="space-y-6">
              <div className="grid grid-cols-12 gap-4 text-xs font-bold text-[#666666] uppercase tracking-wider px-4">
                <div className="col-span-1">Table?</div>
                <div className="col-span-3">Structure/Table Name</div>
                <div className="col-span-3">Data Type</div>
                <div className="col-span-4">ADT Style Fields (Optional)</div>
                <div className="col-span-1"></div>
              </div>

              <div className="space-y-4">
                <AnimatePresence mode="popLayout">
                  {bindings.map((binding) => (
                    <motion.div 
                      key={binding.id}
                      initial={{ opacity: 0, x: -20 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, scale: 0.95 }}
                      className="grid grid-cols-12 gap-4 items-start p-4 bg-[#F8F9FA] rounded-xl border border-[#E5E5E5] group"
                    >
                      <div className="col-span-1 flex justify-center pt-3">
                        <input 
                          type="checkbox" 
                          checked={binding.isTable}
                          onChange={(e) => updateBinding(binding.id, 'isTable', e.target.checked)}
                          className="w-5 h-5 rounded border-[#E5E5E5] text-[#0070F3] focus:ring-[#0070F3]"
                        />
                      </div>
                      <div className="col-span-3">
                        <input 
                          type="text" 
                          placeholder="e.g. IT_DATA"
                          value={binding.name}
                          onChange={(e) => updateBinding(binding.id, 'name', e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ''))}
                          className="w-full bg-white border border-[#E5E5E5] rounded-lg px-4 py-2 text-sm focus:ring-2 focus:ring-[#0070F3] focus:border-transparent transition-all outline-none font-mono"
                        />
                      </div>
                      <div className="col-span-3">
                        <input 
                          type="text" 
                          placeholder="e.g. ZAE_TT_MAIL_PRCS"
                          value={binding.type}
                          onChange={(e) => updateBinding(binding.id, 'type', e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ''))}
                          className="w-full bg-white border border-[#E5E5E5] rounded-lg px-4 py-2 text-sm focus:ring-2 focus:ring-[#0070F3] focus:border-transparent transition-all outline-none font-mono"
                        />
                      </div>
                      <div className="col-span-4">
                        <textarea 
                          placeholder="define structure zae_s_ai_ekko { ... }"
                          value={binding.adtFields || ''}
                          onChange={(e) => updateBinding(binding.id, 'adtFields', e.target.value)}
                          rows={3}
                          className="w-full bg-white border border-[#E5E5E5] rounded-lg px-4 py-2 text-xs focus:ring-2 focus:ring-[#0070F3] focus:border-transparent transition-all outline-none font-mono resize-none"
                        />
                      </div>
                      <div className="col-span-1 flex justify-end pt-2">
                        <button 
                          onClick={() => removeBinding(binding.id)}
                          className="p-2 text-[#666666] hover:text-red-500 hover:bg-red-50 rounded-lg transition-all opacity-0 group-hover:opacity-100"
                        >
                          <Trash2 className="w-5 h-5" />
                        </button>
                      </div>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>

      <div className="flex items-center justify-start pt-4">
        <button 
          onClick={addBinding}
          className="flex items-center gap-2 text-sm font-bold text-[#0070F3] hover:bg-[#0070F3]/5 px-4 py-2 rounded-lg transition-all"
        >
          <Plus className="w-4 h-4" />
          Add Another Binding
        </button>
      </div>
    </div>
  </div>
</section>

        {/* Section 2: Screenshot Upload & Layout Analysis */}
        <section className="space-y-6">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-[#0070F3]/10 flex items-center justify-center text-[#0070F3] font-bold text-sm">2</div>
            <h2 className="text-2xl font-bold tracking-tight">Form Layout Generation</h2>
          </div>
          
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            {/* Left Column: Upload & Suggested Bindings */}
            <div className="space-y-6">
              <div 
                onClick={() => fileInputRef.current?.click()}
                className={`relative h-[400px] border-2 border-dashed rounded-2xl flex flex-col items-center justify-center cursor-pointer transition-all duration-300 group ${
                  screenshot ? 'border-[#0070F3] bg-[#0070F3]/5' : 'border-[#E5E5E5] hover:border-[#0070F3] hover:bg-[#0070F3]/5'
                }`}
              >
                <input 
                  type="file" 
                  ref={fileInputRef} 
                  className="hidden" 
                  accept="image/*" 
                  onChange={handleFileUpload} 
                />
                
                {screenshot ? (
                  <img src={screenshot} alt="Screenshot" className="absolute inset-0 w-full h-full object-contain p-4 rounded-2xl" />
                ) : (
                  <div className="text-center space-y-4">
                    <div className="w-16 h-16 bg-[#F0F0F0] rounded-full flex items-center justify-center mx-auto group-hover:scale-110 transition-transform">
                      <Upload className="text-[#666666] w-8 h-8" />
                    </div>
                    <div>
                      <p className="text-lg font-semibold">Upload Form Screenshot</p>
                      <p className="text-sm text-[#666666]">Click or drag and drop your form image here</p>
                    </div>
                  </div>
                )}
                
                {isAnalyzing && (
                  <div className="absolute inset-0 bg-white/80 backdrop-blur-sm flex flex-col items-center justify-center rounded-2xl z-10">
                    <Loader2 className="w-10 h-10 text-[#0070F3] animate-spin mb-4" />
                    <p className="font-semibold text-[#0070F3]">Analyzing layout with Gemini AI...</p>
                  </div>
                )}
              </div>

              {/* Required Data Bindings */}
              {mergedBindings.length > 0 && (
                <motion.div 
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="bg-white border border-[#E5E5E5] rounded-2xl p-6 shadow-sm space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold uppercase tracking-wider text-[#666666]">Required Data Bindings</h3>
                  </div>
                  <div className="grid grid-cols-2 gap-6">
                    <div className="space-y-2">
                       <p className="text-[10px] font-bold text-[#999999] uppercase tracking-widest">Header Fields / Structures</p>
                       <div className="bg-[#F8F9FA] rounded-xl p-3 font-mono text-[10px] space-y-1 max-h-[200px] overflow-y-auto custom-scrollbar">
                         {mergedBindings.filter(f => f.type !== 'table').map((f, i) => (
                           <div key={i} className="flex justify-between items-center py-1 border-b border-[#E5E5E5]/50 last:border-0">
                             <span className="text-[#0070F3] font-bold">{f.name}</span>
                             <span className="text-[#999999] text-[8px] px-1.5 py-0.5 bg-white rounded border border-[#E5E5E5]">{f.type}</span>
                           </div>
                         ))}
                       </div>
                    </div>
                    <div className="space-y-2">
                       <p className="text-[10px] font-bold text-[#999999] uppercase tracking-widest">Tables</p>
                       <div className="bg-[#F8F9FA] rounded-xl p-3 font-mono text-[10px] space-y-3 max-h-[200px] overflow-y-auto custom-scrollbar">
                         {mergedBindings.filter(f => f.type === 'table').map((f, i) => (
                           <div key={i} className="space-y-1.5">
                             <div className="flex justify-between items-center border-b border-[#E5E5E5] pb-1">
                               <span className="text-purple-600 font-bold">{f.name}</span>
                               <span className="text-[8px] px-1.5 py-0.5 bg-purple-50 text-purple-600 rounded border border-purple-100 uppercase">Table</span>
                             </div>
                             <div className="pl-2 space-y-1 opacity-70">
                               {f.columns?.map((c, ci) => (
                                 <div key={ci} className="flex justify-between items-center">
                                   <span>{c}</span>
                                   <span className="text-[8px] text-[#999999] italic">{f.columnLabels?.[ci] || ''}</span>
                                 </div>
                               ))}
                             </div>
                           </div>
                         ))}
                       </div>
                    </div>
                  </div>
                </motion.div>
              )}
            </div>

            {/* Right Column: Analysis Results */}
            <div className="bg-white border border-[#E5E5E5] rounded-2xl p-6 flex flex-col h-[400px] lg:h-auto lg:max-h-[600px]">
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-lg font-bold">Detected Layout Elements</h3>
                <span className="bg-[#F0F0F0] px-3 py-1 rounded-full text-xs font-bold text-[#666666]">
                  {detectedFields.length} Elements Found
                </span>
              </div>
              
              <div className="flex-1 overflow-y-auto space-y-3 pr-2 custom-scrollbar mb-6">
                {detectedFields.length > 0 ? (
                  detectedFields.map((field, idx) => (
                    <motion.div 
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: idx * 0.05 }}
                      key={idx} 
                      className="flex flex-col p-4 bg-[#F8F9FA] rounded-xl border border-transparent hover:border-[#0070F3]/30 transition-colors gap-3"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-4">
                          <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${getIconBg(field.type)}`}>
                            {getFieldIcon(field.type)}
                          </div>
                          <div>
                            <p className="font-bold text-sm">{field.label}</p>
                            <input 
                              type="text"
                              value={field.name}
                              onChange={(e) => updateDetectedField(idx, { name: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') })}
                              className="text-xs text-[#666666] font-mono bg-transparent border-b border-transparent hover:border-[#0070F3] focus:border-[#0070F3] focus:outline-none w-full"
                            />
                            <p className="text-[10px] text-[#999999] uppercase mt-0.5">{field.type}</p>
                          </div>
                        </div>
                      </div>
                      {field.type === 'table' && field.columns && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {field.columns.map((c, i) => (
                            <span key={i} className="text-[10px] bg-white px-2 py-0.5 rounded border border-[#E5E5E5] text-[#666666]">{c}</span>
                          ))}
                        </div>
                      )}
                    </motion.div>
                  ))
                ) : (
                  <div className="h-full flex flex-col items-center justify-center text-center space-y-4 opacity-40">
                    <Table className="w-12 h-12" />
                    <p className="text-sm font-medium">Upload a screenshot to see layout analysis</p>
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-[#E5E5E5] space-y-4">
                <button 
                  onClick={handleCreatePreview}
                  disabled={detectedFields.length === 0}
                  className="w-full bg-[#0070F3] text-white px-8 py-3 rounded-xl font-bold text-sm shadow-lg shadow-[#0070F3]/20 hover:bg-[#0061D1] active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  Create Preview
                  <ChevronRight className="w-4 h-4" />
                </button>

                {/* Error Popup */}
                <AnimatePresence>
                  {error && (
                    <motion.div 
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 20 }}
                      className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-3 shadow-sm"
                    >
                      <div className="bg-red-100 p-1.5 rounded-lg text-red-600">
                        <AlertCircle className="w-5 h-5" />
                      </div>
                      <div className="flex-1">
                        <h3 className="font-bold text-red-800 text-sm">Validation Error</h3>
                        <p className="text-xs text-red-700 mt-0.5">{error}</p>
                      </div>
                      <button onClick={() => setError(null)} className="text-red-400 hover:text-red-600">
                        <X className="w-4 h-4" />
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>
        </section>

        {/* New Section: Layout Preview */}
        <section 
          id="layout-preview"
          className="space-y-6 pt-12 border-t border-[#E5E5E5]"
        >
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-[#0070F3]/10 flex items-center justify-center text-[#0070F3] font-bold text-sm">3</div>
            <h2 className="text-2xl font-bold tracking-tight">Layout Preview</h2>
          </div>

          <div className="space-y-8">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
              {/* Left: Original Screenshot */}
              <div className="bg-white border border-[#E5E5E5] rounded-2xl shadow-sm overflow-hidden flex flex-col min-h-[600px]">
                <div className="bg-[#F8F9FA] border-b border-[#E5E5E5] px-6 py-3 flex items-center justify-between">
                  <span className="text-xs font-bold text-[#666666] uppercase tracking-wider">Original Screenshot</span>
                </div>
                <div className="flex-1 p-4 bg-[#F0F0F0] flex items-center justify-center">
                  {screenshot ? (
                    <img src={screenshot} alt="Original" className="max-w-full max-h-full object-contain rounded-lg shadow-lg" />
                  ) : (
                    <div className="text-[#999999] text-sm flex flex-col items-center gap-2">
                      <ImageIcon className="w-8 h-8 opacity-50" />
                      <p>Upload a screenshot to see it here</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Right: Visual Mockup */}
              <div className="bg-white border border-[#E5E5E5] rounded-2xl shadow-sm overflow-hidden flex flex-col min-h-[600px]">
                <div className="bg-[#F8F9FA] border-b border-[#E5E5E5] px-6 py-3 flex items-center justify-between">
                  <span className="text-xs font-bold text-[#666666] uppercase tracking-wider">Visual Mockup (A4 Portrait)</span>
                  <div className="flex gap-1">
                    <div className="w-2 h-2 rounded-full bg-red-400" />
                    <div className="w-2 h-2 rounded-full bg-yellow-400" />
                    <div className="w-2 h-2 rounded-full bg-green-400" />
                  </div>
                </div>
                
                <div className="flex-1 p-8 bg-[#F0F0F0] overflow-y-auto custom-scrollbar flex justify-center">
                  {!isPreviewGenerated ? (
                    <div className="h-full flex flex-col items-center justify-center text-center space-y-4 opacity-40">
                      <LayoutTemplate className="w-12 h-12" />
                      <p className="text-sm font-medium">Your generated preview will be shown here.</p>
                    </div>
                  ) : (
                    <div className="w-full max-w-[210mm] min-h-[297mm] bg-white shadow-2xl p-[10mm] space-y-6 font-sans text-[#1A1A1A]">
                      {/* Content in Exact Visual Order from Screenshot */}
                      <div className="space-y-6">
                        {(() => {
                          const seenTables = new Set<string>();
                          
                          // Group fields into rows based on Y coordinate
                          const rows: FormField[][] = [];
                          const sortedFields = [...detectedFields].sort((a, b) => (a.y || 0) - (b.y || 0));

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

                        const resolvedBindings = resolveFieldBindings(detectedFields, bindings, manualBindings);

                        return rows.map((row, rowIndex) => {
                          if (row.length === 1 && row[0].type === 'title') {
                            const field = row[0];
                            return (
                              <div key={rowIndex} className="text-center border-b-2 border-black pb-4 mb-4">
                                <h1 className="text-xl font-bold uppercase tracking-widest">{field.label || field.name}</h1>
                              </div>
                            );
                          } else if (row.length === 1 && row[0].type === 'table') {
                            const field = row[0];
                            const resolved = resolvedBindings[field.id];
                            const match = resolved?.binding;
                            const manualMatchId = manualBindings[field.id];
                            
                            const cols = field.columnLabels && field.columnLabels.length > 0 
                              ? field.columnLabels 
                              : (field.columns || ['Col 1', 'Col 2', 'Col 3']);
                              
                            return (
                              <div key={rowIndex} className="space-y-2 pt-2">
                                <div className="flex justify-between items-end">
                                  <h3 className="text-[11px] font-bold text-gray-800 uppercase tracking-wider">{field.label || 'Table'}</h3>
                                  <div className="flex items-center gap-1">
                                    {!match && <AlertCircle className="w-3 h-3 text-amber-500" />}
                                    <select 
                                      className={`text-[9px] border rounded px-1 py-0.5 outline-none max-w-[140px] font-mono ${
                                        match 
                                          ? 'border-purple-200 bg-purple-50 text-purple-700' 
                                          : 'border-amber-300 bg-amber-50 text-amber-800'
                                      }`}
                                      value={manualMatchId || (match ? match.id : "")}
                                      onChange={(e) => setManualBindings(prev => ({ ...prev, [field.id]: e.target.value }))}
                                    >
                                      <option value="" disabled>Select Binding...</option>
                                      {bindings.filter(b => b.isTable && b.name.trim()).map(b => (
                                        <option key={b.id} value={b.id}>{b.name}</option>
                                      ))}
                                    </select>
                                  </div>
                                </div>
                                <table className="w-full border-collapse border border-black text-[9px]">
                                  <thead>
                                    <tr className="bg-[#F8F9FA]">
                                      {cols.map((c, ci) => (
                                        <th key={ci} className="border border-black p-1.5 text-left font-bold uppercase">{c}</th>
                                      ))}
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {[1, 2, 3].map(r => (
                                      <tr key={r}>
                                        {cols.map((_, ci) => (
                                          <td key={ci} className="border border-black p-1.5 h-6" />
                                        ))}
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            );
                          } else {
                            // Sort fields in the row by X coordinate (if available, otherwise keep original order)
                            const sortedRow = [...row].sort((a, b) => (a.x || 0) - (b.x || 0));
                            
                            return (
                              <div key={rowIndex} className="flex gap-4 w-full flex-nowrap overflow-hidden">
                                {sortedRow.map((field, colIndex) => {
                                  const manualMatchVal = manualBindings[field.id];
                                  const resolved = resolvedBindings[field.id];
                                  const match = resolved?.binding;
                                  const matchedFieldName = resolved?.adtField || '';

                                  const structureOptions = bindings.filter(b => !b.isTable && b.name.trim()).flatMap(b => {
                                    const adtFields = parseAdtFields(b.adtFields);
                                    if (adtFields.length === 0) {
                                      return [{ value: b.id, label: b.name }];
                                    }
                                    return adtFields.map(f => ({ value: `${b.id}|${f}`, label: `${b.name}-${f}` }));
                                  });

                                  return (
                                    <div key={colIndex} className="flex-1 flex flex-row items-center gap-2 min-w-0">
                                      <div className="w-[70px] flex-shrink-0">
                                        <span className="text-[10px] font-bold text-gray-800 uppercase truncate block" title={field.label || field.name}>
                                          {field.label || field.name}
                                        </span>
                                      </div>
                                      
                                      <div className="flex-1 flex flex-col gap-1 min-w-0">
                                        <div className="flex justify-end">
                                          <div className="flex items-center gap-1 shrink-0 w-full justify-end">
                                            {!match && <AlertCircle className="w-3 h-3 text-amber-500 shrink-0" />}
                                            <select 
                                              className={`text-[8px] border rounded px-1 py-0.5 outline-none w-full max-w-[160px] truncate font-mono ${
                                                match 
                                                  ? 'border-blue-200 bg-blue-50 text-[#0070F3]' 
                                                  : 'border-amber-300 bg-amber-50 text-amber-800'
                                              }`}
                                              value={manualMatchVal || (match ? (matchedFieldName ? `${match.id}|${matchedFieldName}` : match.id) : "")}
                                              onChange={(e) => setManualBindings(prev => ({ ...prev, [field.id]: e.target.value }))}
                                              title={match ? (matchedFieldName ? `${match.name}-${matchedFieldName}` : match.name) : "Select Binding..."}
                                            >
                                              <option value="" disabled>Select Binding...</option>
                                              {structureOptions.map(opt => (
                                                <option key={opt.value} value={opt.value}>{opt.label}</option>
                                              ))}
                                            </select>
                                          </div>
                                        </div>
                                        {field.hasBorder !== false ? (
                                          <div className="w-full h-6 border-b border-black mt-1" />
                                        ) : (
                                          <div className="w-full h-6 mt-1" />
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            );
                          }
                        });
                        })()}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Bottom: Finalize Generation */}
            <div className="max-w-4xl mx-auto w-full">
              <div className="bg-white border border-[#E5E5E5] rounded-2xl p-8 shadow-sm space-y-6">
                <div className="flex flex-col items-center gap-4">
                  <p className="text-sm text-[#666666] font-medium">Satisfied with the design? Proceed to generate the final XML files.</p>
                  <button 
                    onClick={handleFinalizeGeneration}
                    disabled={!isPreviewGenerated}
                    className="bg-[#0070F3] text-white px-12 py-4 rounded-2xl font-bold text-lg shadow-xl shadow-[#0070F3]/20 hover:bg-[#0061D1] active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-3"
                  >
                    <FileCode className="w-6 h-6" />
                    Generate XML Files
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Section 4: XML Code Output */}
        <AnimatePresence>
          {showDownloadSection && interfaceXml && formXml && (
            <motion.section 
              id="download-section"
              initial={{ opacity: 0, y: 40 }}
              animate={{ opacity: 1, y: 0 }}
              className="space-y-6 pt-12 border-t border-[#E5E5E5]"
            >
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-[#0070F3]/10 flex items-center justify-center text-[#0070F3] font-bold text-sm">4</div>
                <h2 className="text-2xl font-bold tracking-tight">Download & Review XML</h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <button 
              onClick={() => downloadXml(interfaceXml, 'interface.xml')}
              disabled={!interfaceXml}
              className="flex items-center justify-center gap-3 bg-white border border-[#E5E5E5] hover:border-[#0070F3] hover:text-[#0070F3] p-6 rounded-2xl font-bold transition-all disabled:opacity-50 disabled:cursor-not-allowed group"
            >
              <div className="bg-[#0070F3]/10 p-3 rounded-xl group-hover:bg-[#0070F3] group-hover:text-white transition-all">
                <Download className="w-6 h-6" />
              </div>
              <div className="text-left">
                <p className="text-sm text-[#666666] font-medium uppercase tracking-wider">Download</p>
                <p className="text-lg">Interface XML</p>
              </div>
            </button>

            <button 
              onClick={() => downloadXml(formXml, 'form_layout.xml')}
              disabled={!formXml}
              className="flex items-center justify-center gap-3 bg-white border border-[#E5E5E5] hover:border-[#0070F3] hover:text-[#0070F3] p-6 rounded-2xl font-bold transition-all disabled:opacity-50 disabled:cursor-not-allowed group"
            >
              <div className="bg-[#0070F3]/10 p-3 rounded-xl group-hover:bg-[#0070F3] group-hover:text-white transition-all">
                <Download className="w-6 h-6" />
              </div>
              <div className="text-left">
                <p className="text-sm text-[#666666] font-medium uppercase tracking-wider">Download</p>
                <p className="text-lg">Form Layout XML</p>
              </div>
            </button>
          </div>

          <div className="bg-[#1E1E1E] rounded-3xl overflow-hidden shadow-2xl border border-white/10">
            {/* Toggle Header */}
            <button 
              onClick={() => setIsCodeExpanded(!isCodeExpanded)}
              className="w-full flex items-center justify-between px-8 py-6 text-white hover:bg-white/5 transition-all"
            >
              <div className="flex items-center gap-3">
                <FileCode className="w-5 h-5 text-[#0070F3]" />
                <span className="font-bold tracking-tight">Code Review Section</span>
              </div>
              {isCodeExpanded ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
            </button>

            <AnimatePresence>
              {isCodeExpanded && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.3, ease: 'easeInOut' }}
                  className="overflow-hidden"
                >
                  {/* Tabs */}
                  <div className="flex border-b border-white/10 px-6">
                    <button 
                      onClick={() => setActiveTab('interface')}
                      className={`px-6 py-3 text-sm font-bold transition-all relative ${
                        activeTab === 'interface' ? 'text-white' : 'text-white/40 hover:text-white/60'
                      }`}
                    >
                      Interface XML
                      {activeTab === 'interface' && (
                        <motion.div layoutId="tab" className="absolute bottom-0 left-0 right-0 h-1 bg-[#0070F3] rounded-t-full" />
                      )}
                    </button>
                    <button 
                      onClick={() => setActiveTab('form')}
                      className={`px-6 py-3 text-sm font-bold transition-all relative ${
                        activeTab === 'form' ? 'text-white' : 'text-white/40 hover:text-white/60'
                      }`}
                    >
                      Form Layout XML
                      {activeTab === 'form' && (
                        <motion.div layoutId="tab" className="absolute bottom-0 left-0 right-0 h-1 bg-[#0070F3] rounded-t-full" />
                      )}
                    </button>
                  </div>

                  {/* Code View */}
                  <div className="relative group">
                    <div className="absolute top-4 right-6 z-10 flex items-center gap-2">
                      {copySuccess && (
                        <motion.span 
                          initial={{ opacity: 0, x: 10 }}
                          animate={{ opacity: 1, x: 0 }}
                          className="text-xs font-bold text-green-400 flex items-center gap-1"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          Copied!
                        </motion.span>
                      )}
                      <button 
                        onClick={() => copyToClipboard(activeTab === 'interface' ? interfaceXml : formXml)}
                        className="bg-white/10 hover:bg-white/20 text-white p-2 rounded-lg transition-all backdrop-blur-md"
                      >
                        <Copy className="w-5 h-5" />
                      </button>
                    </div>

                    <pre className="p-8 text-sm font-mono text-white/80 overflow-x-auto max-h-[600px] custom-scrollbar leading-relaxed">
                      <code>{activeTab === 'interface' ? (interfaceXml || '<!-- Generate XML to see code here -->') : (formXml || '<!-- Generate XML to see code here -->')}</code>
                    </pre>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  </main>

      <footer className="max-w-7xl mx-auto px-6 py-12 border-t border-[#E5E5E5] text-center">
        <p className="text-sm text-[#666666]">
          Built for SAP & Adobe Forms Integration • Powered by Gemini AI
        </p>
      </footer>

      <style>{`
        .custom-scrollbar::-webkit-scrollbar {
          width: 8px;
          height: 8px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: rgba(0,0,0,0.1);
          border-radius: 10px;
        }
        .bg-[#1E1E1E] .custom-scrollbar::-webkit-scrollbar-thumb {
          background: rgba(255,255,255,0.1);
        }
      `}</style>
    </div>
  );
}
