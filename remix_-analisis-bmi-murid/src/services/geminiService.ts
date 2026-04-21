import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

export async function getBMIDignistic(name: string, age: number, gender: string, weight: number, height: number, bmi: number, category: string) {
  try {
    const prompt = `Anda adalah seorang pakar kesihatan sekolah. 
Berikan nasihat kesihatan ringkas (maksimum 150 patah perkataan) dalam Bahasa Melayu untuk murid berikut:
Nama: ${name}
Umur: ${age} tahun
Jantina: ${gender === 'L' ? 'Lelaki' : 'Perempuan'}
Berat: ${weight} kg
Tinggi: ${height} m
BMI: ${bmi}
Kategori: ${category}

Nasihat haruslah membina, positif, dan memberikan cadangan praktikal dari segi pemakanan dan aktiviti fizikal yang sesuai untuk umur mereka.`;

    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: prompt,
      config: {
          temperature: 0.7,
      }
    });

    return response.text || "Nasihat tidak dapat dijana buat masa ini.";
  } catch (error) {
    console.error("Gemini API error:", error);
    return "Maaf, sistem AI sedang sibuk. Sila cuba kemudian.";
  }
}
