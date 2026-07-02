# AI-Powered Form Digitizer

This project is a React application built with Vite and Tailwind CSS that utilizes the Gemini API to analyze images of SAP forms, extract layout and structure, and generate an XDP (Adobe LiveCycle) document.

## Prerequisites

- **Node.js**: Ensure you have Node.js installed (v18 or higher recommended).
- **Gemini API Key**: You need a valid API key from Google AI Studio.

## Getting Started

1. **Install Dependencies**
   Navigate to the project root directory and run:
   \`\`\`bash
   npm install
   \`\`\`

2. **Environment Variables**
   Create a \`.env\` file in the root directory and add your Gemini API Key:
   \`\`\`env
   GEMINI_API_KEY="your_actual_api_key_here"
   \`\`\`
   *(See \`.env.example\` for reference).*

3. **Start the Development Server**
   Run the following command to start the application locally:
   \`\`\`bash
   npm run dev
   \`\`\`
   Open your browser and navigate to \`http://localhost:3000\` (or the port specified in your console).

## Build for Production

To build the project for production deployment, run:
\`\`\`bash
npm run build
\`\`\`
This will generate optimized static files in the \`dist\` directory.

To preview the production build locally:
\`\`\`bash
npm run preview
\`\`\`

## Technologies Used

- React
- Vite
- Tailwind CSS
- Google Gen AI SDK
- Lucide React (Icons)

## Application Link
https://sap-adobe-form-xml-generator-78105541641.us-west1.run.app/
