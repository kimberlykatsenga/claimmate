import 'dotenv/config';
import { GoogleGenAI } from '@google/genai';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const response = await ai.models.generateContent({
  model: 'gemini-3.5-flash',
  contents: 'Say hello to Kimberly in one short sentence.',
});

console.log(response.text);