export interface FormField {
  id: string;
  name: string;
  type: 'text' | 'number' | 'date' | 'table' | 'barcode' | 'title';
  label: string;
  x?: number; // Horizontal position for sorting (0-1000)
  y?: number; // Vertical position for sorting (0-1000)
  columns?: string[]; // For tables
  columnLabels?: string[]; // For tables (v1.1.1+)
  columnWidths?: number[]; // Array of flex ratios or percentages for the columns
  barcodeValue?: string; // Example data to calculate length
  barcodeType?: 'code128' | 'qrcode'; // Type of barcode
  hasBorder?: boolean; // Whether the field visually has a border or underline
}

export interface BindingInfo {
  id: string;
  name: string; // e.g., IT_DATA, GS_HEADER
  type: string; // e.g., ZAE_TT_MAIL_PRCS, ZAE_S_HEADER
  isTable: boolean;
  adtFields?: string; // ADT style field definitions
}

export interface GeneratedXml {
  interface: string;
  form: string;
}
