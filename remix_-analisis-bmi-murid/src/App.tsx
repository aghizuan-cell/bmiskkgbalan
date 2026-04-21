/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Plus, 
  Trash2, 
  Download, 
  UserPlus, 
  BarChart3, 
  Table as TableIcon, 
  Search,
  Calculator,
  Ruler,
  AlertCircle,
  Upload,
  Lock,
  User,
  LogIn,
  LogOut,
  History,
  FileText,
  BrainCircuit,
  LayoutGrid,
  ChevronRight,
  Printer
} from 'lucide-react';
import { 
  PieChart, 
  Pie, 
  Cell, 
  ResponsiveContainer, 
  Tooltip as RechartsTooltip, 
  Legend 
} from 'recharts';
import { cn } from './lib/utils';
import { db, auth } from './lib/firebase';
import { 
  collection, 
  onSnapshot, 
  addDoc, 
  deleteDoc, 
  doc, 
  query, 
  where, 
  setDoc,
  orderBy,
  limit
} from 'firebase/firestore';
import { onAuthStateChanged, signInAnonymously, signOut } from 'firebase/auth';
import { getBMIDignistic } from './services/geminiService';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

// --- Types ---

type BMICategory = 'Kurang Berat' | 'Berat Normal' | 'Berlebihan Berat' | 'Obesiti';

interface Student {
  id: string;
  name: string;
  studentClass: string;
  age: number;
  gender: 'L' | 'P';
  createdAt: number;
  ownerId: string;
}

interface Measurement {
  id: string;
  studentId: string;
  weight: number;
  height: number;
  bmi: number;
  category: BMICategory;
  date: number;
  ownerId: string;
  advice?: string;
}

// --- Constants & Helpers ---

const CATEGORY_COLORS: Record<BMICategory, string> = {
  'Kurang Berat': '#38bdf8', // Light blue
  'Berat Normal': '#10b981', // Emerald
  'Berlebihan Berat': '#f59e0b', // Amber
  'Obesiti': '#ef4444', // Red
};

/**
 * WHO 2007 BMI-for-age simplified thresholds (Age, Gender)
 * Gender: 'L' (Lelaki), 'P' (Perempuan)
 * Values derived from provided image tables for ages 5-9.
 * For 10-19, kept previous WHO standard values.
 */
const CHILD_BMI_LIMITS: Record<string, Record<number, { min_normal: number; normal_max: number; overweight_max: number }>> = {
  'L': {
    5:  { min_normal: 13.0, normal_max: 16.6, overweight_max: 18.3 },
    6:  { min_normal: 13.0, normal_max: 16.8, overweight_max: 18.5 },
    7:  { min_normal: 13.1, normal_max: 17.0, overweight_max: 19.0 },
    8:  { min_normal: 13.3, normal_max: 17.4, overweight_max: 19.7 },
    9:  { min_normal: 13.5, normal_max: 17.9, overweight_max: 20.5 },
    10: { min_normal: 13.7, normal_max: 18.4, overweight_max: 21.4 },
    11: { min_normal: 14.1, normal_max: 19.1, overweight_max: 22.5 },
    12: { min_normal: 14.5, normal_max: 19.8, overweight_max: 23.6 },
    13: { min_normal: 15.0, normal_max: 20.7, overweight_max: 24.8 },
    14: { min_normal: 15.5, normal_max: 21.7, overweight_max: 25.9 },
    15: { min_normal: 16.0, normal_max: 22.6, overweight_max: 27.0 },
    16: { min_normal: 16.5, normal_max: 23.4, overweight_max: 27.9 },
    17: { min_normal: 16.9, normal_max: 24.2, overweight_max: 28.6 },
    18: { min_normal: 17.3, normal_max: 24.9, overweight_max: 29.2 },
    19: { min_normal: 17.6, normal_max: 25.3, overweight_max: 29.7 },
  },
  'P': {
    5:  { min_normal: 12.7, normal_max: 16.9, overweight_max: 18.9 },
    6:  { min_normal: 12.7, normal_max: 17.0, overweight_max: 19.2 },
    7:  { min_normal: 12.7, normal_max: 17.3, overweight_max: 19.8 },
    8:  { min_normal: 12.9, normal_max: 17.7, overweight_max: 20.6 },
    9:  { min_normal: 13.1, normal_max: 18.3, overweight_max: 21.5 },
    10: { min_normal: 13.5, normal_max: 19.0, overweight_max: 22.6 },
    11: { min_normal: 13.9, normal_max: 19.8, overweight_max: 23.7 },
    12: { min_normal: 14.4, normal_max: 20.7, overweight_max: 25.0 },
    13: { min_normal: 14.9, normal_max: 21.7, overweight_max: 26.2 },
    14: { min_normal: 15.4, normal_max: 22.6, overweight_max: 27.3 },
    15: { min_normal: 15.9, normal_max: 23.4, overweight_max: 28.2 },
    16: { min_normal: 16.3, normal_max: 24.0, overweight_max: 28.9 },
    17: { min_normal: 16.7, normal_max: 24.4, overweight_max: 29.3 },
    18: { min_normal: 16.9, normal_max: 24.7, overweight_max: 29.5 },
    19: { min_normal: 17.1, normal_max: 24.9, overweight_max: 29.7 },
  }
};

const calculateBMI = (weight: number, heightM: number, age: number, gender: 'L' | 'P'): { bmi: number; category: BMICategory } => {
  const bmi = weight / (heightM * heightM);
  const roundedBMI = parseFloat(bmi.toFixed(2));
  
  // Use WHO child standards (5-19 years) based on height in Meters
  // Clamp age for lookup
  const lookupAge = Math.max(5, Math.min(19, age));
  const limits = CHILD_BMI_LIMITS[gender][lookupAge];

  let category: BMICategory = 'Berat Normal';
  if (roundedBMI < limits.min_normal) category = 'Kurang Berat';
  else if (roundedBMI <= limits.normal_max) category = 'Berat Normal';
  else if (roundedBMI <= limits.overweight_max) category = 'Berlebihan Berat';
  else category = 'Obesiti';

  return { bmi: roundedBMI, category };
};

// --- Components ---

const Card = ({ children, className, title, icon: Icon, headerAction }: { children: React.ReactNode, className?: string, title?: string, icon?: React.ElementType, headerAction?: React.ReactNode }) => (
  <div className={cn("bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex flex-col", className)}>
    {title && (
      <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
        <div className="flex items-center gap-2.5">
          {Icon && <Icon className="w-4 h-4 text-slate-400" />}
          <h3 className="text-sm font-bold text-slate-700 uppercase tracking-widest">{title}</h3>
        </div>
        {headerAction}
      </div>
    )}
    <div className="p-5 flex-1">{children}</div>
  </div>
);

const StatCard = ({ title, value, percentage, colorClass, labelColorClass }: { title: string, value: number, percentage?: number, colorClass: string, labelColorClass: string }) => (
  <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-200">
    <p className={cn("text-[10px] font-bold uppercase tracking-widest mb-1", labelColorClass)}>{title}</p>
    <div className="flex items-baseline gap-2">
      <p className="text-3xl font-light text-slate-800">{value}</p>
      {percentage !== undefined && <span className="text-xs text-slate-400 font-normal">{percentage}%</span>}
    </div>
    <div className="mt-3 w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
      <div 
        className={cn("h-full transition-all duration-1000", colorClass)} 
        style={{ width: percentage !== undefined ? `${percentage}%` : '100%' }}
      ></div>
    </div>
  </div>
);

export default function App() {
  const [isLoggedIn, setIsLoggedIn] = useState(localStorage.getItem('is_logged_in') === 'true');
  const [loginFields, setLoginFields] = useState({ username: '', password: '' });
  const [loginError, setLoginError] = useState('');
  const [isAuthLoading, setIsAuthLoading] = useState(true);

  const [students, setStudents] = useState<Student[]>([]);
  const [measurements, setMeasurements] = useState<Measurement[]>([]);
  const [formData, setFormData] = useState({
    name: '',
    studentClass: '',
    age: '',
    gender: 'L' as 'L' | 'P',
    weight: '',
    height: '',
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'dashboard' | 'list' | 'bulk' | 'class-analysis'>('dashboard');
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const [isAIGenerating, setIsAIGenerating] = useState(false);

  // Firebase Auth & Sync
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setIsAuthLoading(false);
      if (user) {
        // Students sync
        const qStudents = query(collection(db, 'students'), where('ownerId', '==', user.uid));
        const unsubscribeStudents = onSnapshot(qStudents, (snapshot) => {
          setStudents(snapshot.docs.map(d => ({ ...d.data(), id: d.id })) as Student[]);
        });

        // Measurements sync
        const qMeasurements = query(collection(db, 'measurements'), where('ownerId', '==', user.uid));
        const unsubscribeMeasurements = onSnapshot(qMeasurements, (snapshot) => {
          setMeasurements(snapshot.docs.map(d => ({ ...d.data(), id: d.id })) as Measurement[]);
        });

        return () => {
          unsubscribeStudents();
          unsubscribeMeasurements();
        };
      } else {
        setStudents([]);
        setMeasurements([]);
        if (!isLoggedIn) localStorage.removeItem('is_logged_in');
      }
    });

    return () => unsubscribe();
  }, [isLoggedIn]);

  const latestMeasurements = useMemo(() => {
    const latest: Record<string, Measurement> = {};
    measurements.forEach(m => {
      if (!latest[m.studentId] || m.date > latest[m.studentId].date) {
        latest[m.studentId] = m;
      }
    });
    return latest;
  }, [measurements]);

  const stats = useMemo(() => {
    const total = students.length;
    const categoriesCount = students.reduce((acc, s) => {
      const m = latestMeasurements[s.id];
      const cat = m ? m.category : 'Berat Normal' as BMICategory;
      acc[cat] = (acc[cat] || 0) + 1;
      return acc;
    }, {} as Record<BMICategory, number>);

    const chartData = (Object.keys(CATEGORY_COLORS) as BMICategory[]).map(cat => ({
      name: cat,
      value: categoriesCount[cat] || 0,
    }));

    // Class Stats
    const classStats = students.reduce((acc, s) => {
       const m = latestMeasurements[s.id];
       if (!acc[s.studentClass]) acc[s.studentClass] = { total: 0, normal: 0 };
       acc[s.studentClass].total += 1;
       if (m?.category === 'Berat Normal') acc[s.studentClass].normal += 1;
       return acc;
    }, {} as Record<string, { total: number, normal: number }>);

    return { total, categoriesCount, chartData, classStats };
  }, [students, latestMeasurements]);

  const filteredStudents = useMemo(() => {
    return students
      .filter(s => s.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
                   s.studentClass.toLowerCase().includes(searchQuery.toLowerCase()))
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [students, searchQuery]);

  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser) return;

    const weightVal = parseFloat(formData.weight);
    const heightVal = parseFloat(formData.height);
    const ageVal = parseInt(formData.age);

    if (!formData.name || !formData.studentClass || isNaN(weightVal) || isNaN(heightVal) || isNaN(ageVal)) {
      return;
    }

    const { bmi, category } = calculateBMI(weightVal, heightVal, ageVal, formData.gender);

    const studentId = crypto.randomUUID();
    const studentData = {
      id: studentId,
      name: formData.name,
      studentClass: formData.studentClass,
      age: ageVal,
      gender: formData.gender,
      createdAt: Date.now(),
      ownerId: auth.currentUser.uid,
    };

    const measurementId = crypto.randomUUID();
    const measurementData = {
      id: measurementId,
      studentId,
      weight: weightVal,
      height: heightVal,
      bmi,
      category,
      date: Date.now(),
      ownerId: auth.currentUser.uid,
    };

    try {
      await setDoc(doc(db, 'students', studentId), studentData);
      await setDoc(doc(db, 'measurements', measurementId), measurementData);
      setFormData({ name: '', studentClass: '', age: '', gender: 'L', weight: '', height: '' });
    } catch (error) {
      console.error("Error adding student:", error);
      alert("Gagal menyimpan rekod ke pangkalan data.");
    }
  };

  const deleteStudent = async (id: string) => {
    if (!window.confirm("Padam profil murid dan semua sejarah timbangan?")) return;
    try {
      await deleteDoc(doc(db, 'students', id));
      // Optionally delete measurements too, but for simplicity we'll just delete student
      // A better way is a cloud function or batch delete. 
      // For now, we'll just delete associated measurements we found in state
      const associated = measurements.filter(m => m.studentId === id);
      for (const m of associated) {
        await deleteDoc(doc(db, 'measurements', m.id));
      }
    } catch (error) {
      console.error("Error deleting student:", error);
    }
  };

  const generatePDFSlip = (student: Student, measurement: Measurement) => {
    const doc = new jsPDF();
    
    // Header
    doc.setFontSize(20);
    doc.setTextColor(2, 132, 199); // Blue-600
    doc.text("SLIP ANALISIS BMI MURID", 105, 20, { align: 'center' });
    doc.setFontSize(10);
    doc.setTextColor(100);
    doc.text("PORTAL GURU SK KG BALAN", 105, 28, { align: 'center' });
    
    doc.setDrawColor(200);
    doc.line(20, 35, 190, 35);
    
    // Student Info
    doc.setFontSize(12);
    doc.setTextColor(0);
    doc.text(`Nama Murid: ${student.name}`, 20, 50);
    doc.text(`Kelas: ${student.studentClass}`, 20, 58);
    doc.text(`Jantina: ${student.gender === 'L' ? 'Lelaki' : 'Perempuan'}`, 20, 66);
    doc.text(`Umur: ${student.age} Tahun`, 20, 74);
    
    // BMI Info
    autoTable(doc, {
      startY: 85,
      head: [['Parameter', 'Nilai']],
      body: [
        ['Berat', `${measurement.weight} kg`],
        ['Tinggi', `${measurement.height} m`],
        ['BMI', `${measurement.bmi}`],
        ['Kategori', `${measurement.category}`],
        ['Tarikh Timbang', new Date(measurement.date).toLocaleDateString()],
      ],
      theme: 'striped',
      headStyles: { fillColor: [2, 132, 199] }
    });

    // AI Advice
    if (measurement.advice) {
      const finalY = (doc as any).lastAutoTable.finalY + 15;
      doc.setFontSize(12);
      doc.text("NASIHAT KESIHATAN PAUD AI:", 20, finalY);
      doc.setFontSize(10);
      doc.setTextColor(80);
      const splitAdvice = doc.splitTextToSize(measurement.advice, 170);
      doc.text(splitAdvice, 20, finalY + 8);
    }

    doc.save(`Slip_BMI_${student.name}.pdf`);
  };

  const generateAIAdvice = async (student: Student, m: Measurement) => {
    if (isAIGenerating) return;
    setIsAIGenerating(true);
    try {
      const advice = await getBMIDignistic(student.name, student.age, student.gender, m.weight, m.height, m.bmi, m.category);
      await setDoc(doc(db, 'measurements', m.id), { ...m, advice }, { merge: true });
    } catch (e) {
      console.error(e);
    } finally {
      setIsAIGenerating(false);
    }
  };

  const exportToCSV = () => {
    if (students.length === 0) return;
    
    const headers = ['Nama', 'Kelas', 'Jantina', 'Umur', 'Berat (kg)', 'Tinggi (m)', 'BMI', 'Kategori', 'Tarikh Direkod'];
    const rows = students.map(s => [
      s.name,
      s.studentClass,
      s.gender,
      s.age,
      s.weight,
      s.height,
      s.bmi,
      s.category,
      new Date(s.createdAt).toLocaleDateString(),
    ]);

    const csvContent = [headers, ...rows].map(e => e.join(",")).join("\n");
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `Analisis_BMI_Murid_${new Date().toISOString().slice(0,10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !auth.currentUser) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      const text = event.target?.result as string;
      if (!text) return;

      const lines = text.split('\n');
      const currentUid = auth.currentUser?.uid;
      if (!currentUid) return;

      let banyatBerjaya = 0;

      // Skip header, process each line
      for (let i = 1; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) continue;

        const parts = line.split(',');
        if (parts.length < 4) continue;
        
        const [name, studentClass, genderOrWeight, ageOrHeight, weightIfNew, heightIfNew] = parts;
        
        let nameVal = name.trim();
        let classVal = studentClass.trim();
        let genderVal: 'L' | 'P' = 'L';
        let ageVal = 10;
        let weightVal = 0;
        let heightVal = 0;

        if (parts.length >= 6) {
           genderVal = (genderOrWeight.trim().toUpperCase() === 'P' ? 'P' : 'L');
           ageVal = parseInt(ageOrHeight) || 12;
           weightVal = parseFloat(weightIfNew);
           heightVal = parseFloat(heightIfNew);
        } else {
           weightVal = parseFloat(genderOrWeight);
           heightVal = parseFloat(ageOrHeight);
        }

        if (nameVal && classVal && !isNaN(weightVal) && !isNaN(heightVal)) {
          const { bmi, category } = calculateBMI(weightVal, heightVal, ageVal, genderVal);
          const studentId = crypto.randomUUID();
          
          const studentData = {
            id: studentId,
            name: nameVal,
            studentClass: classVal,
            age: ageVal,
            gender: genderVal,
            createdAt: Date.now(),
            ownerId: currentUid
          };

          const measurementId = crypto.randomUUID();
          const measurementData = {
            id: measurementId,
            studentId,
            weight: weightVal,
            height: heightVal,
            bmi,
            category,
            date: Date.now(),
            ownerId: currentUid
          };
          
          try {
            await setDoc(doc(db, 'students', studentId), studentData);
            await setDoc(doc(db, 'measurements', measurementId), measurementData);
            banyatBerjaya++;
          } catch (e) {
            console.error("Error batch upload doc:", e);
          }
        }
      }

      if (banyatBerjaya > 0) {
        alert(`Berjaya memuat naik ${banyatBerjaya} rekod murid.`);
      }
    };
    reader.readAsText(file);
    // Reset input value to allow uploading same file again
    e.target.value = '';
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
      setIsLoggedIn(false);
      localStorage.removeItem('is_logged_in');
    } catch (e) {
      console.error("Logout error:", e);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loginFields.username === 'ybe3503' && loginFields.password === '1234') {
      try {
        await signInAnonymously(auth);
        setIsLoggedIn(true);
        localStorage.setItem('is_logged_in', 'true');
        setLoginError('');
      } catch (err: any) {
        console.error("Firebase auth error:", err);
        if (err.code === 'auth/admin-restricted-operation') {
          setLoginError('Sila aktifkan "Anonymous Sign-in" di Firebase Console (Authentication > Sign-in method).');
        } else {
          setLoginError('Ralat sistem: Gagal menyambung ke pelayan Firebase.');
        }
      }
    } else {
      setLoginError('Username atau kata laluan salah.');
    }
  };

  if (isAuthLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-xs font-bold text-slate-400 uppercase tracking-widest">Menghubungkan ke Sistem...</p>
        </div>
      </div>
    );
  }

  if (!isLoggedIn) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6 font-sans">
        <motion.div 
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="w-full max-w-md bg-white rounded-2xl shadow-xl shadow-slate-200/50 border border-slate-100 overflow-hidden"
        >
          <div className="p-8 text-center bg-slate-900 border-b border-slate-800">
            <div className="w-16 h-16 bg-blue-600 rounded-2xl flex items-center justify-center text-white shadow-lg shadow-blue-900/40 mx-auto mb-4 border border-blue-400/20">
              <Lock className="w-8 h-8" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-white mb-1">
              Portal Guru SK KG BALAN
            </h1>
            <p className="text-slate-400 text-sm font-medium uppercase tracking-[0.15em]">Log Masuk Sistem BMI</p>
          </div>

          <div className="p-8">
            <form onSubmit={handleLogin} className="space-y-5">
              {loginError && (
                <div className="p-3 bg-red-50 border border-red-100 rounded-lg flex items-start gap-3 text-red-600 animate-shake">
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <div className="flex flex-col gap-1">
                    <p className="text-xs font-bold uppercase tracking-wider">Akses Disekat</p>
                    <p className="text-[10px] leading-relaxed">{loginError}</p>
                    {loginError.includes('Firebase Console') && (
                      <p className="text-[9px] font-medium opacity-80 mt-1">
                        Langkah: Buka Firebase Console &gt; Authentication &gt; Sign-in method &gt; Aktifkan 'Anonymous'.
                      </p>
                    )}
                  </div>
                </div>
              )}
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1.5 ml-0.5">Username</label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input 
                    type="text" 
                    required
                    placeholder="Masukkan username"
                    value={loginFields.username}
                    onChange={e => setLoginFields({ ...loginFields, username: e.target.value })}
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all outline-none text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1.5 ml-0.5">Kata Laluan</label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input 
                    type="password" 
                    required
                    placeholder="Masukkan kata laluan"
                    value={loginFields.password}
                    onChange={e => setLoginFields({ ...loginFields, password: e.target.value })}
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all outline-none text-sm"
                  />
                </div>
              </div>

              {loginError && (
                <motion.div 
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  className="flex items-center gap-2 p-3 rounded-lg bg-red-50 text-red-600 text-xs font-medium border border-red-100"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{loginError}</span>
                </motion.div>
              )}

              <button 
                type="submit"
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-3 rounded-lg shadow-lg shadow-blue-100 transition-all text-sm flex items-center justify-center gap-2 mt-2"
              >
                <LogIn className="w-4 h-4" />
                Log Masuk Sekarang
              </button>
            </form>
          </div>
          
          <div className="p-4 bg-slate-50 border-t border-slate-100 text-center">
            <p className="text-[10px] text-slate-400 font-medium uppercase tracking-wider">Hak Cipta Terpelihara &copy; 2026</p>
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-slate-50 text-slate-900 font-sans overflow-hidden selection:bg-blue-100 selection:text-blue-900">
      {/* Sidebar: Navigation & Input */}
      <aside className="w-80 bg-white border-r border-slate-200 p-6 flex flex-col shadow-sm shrink-0 overflow-y-auto">
        <div className="flex items-center gap-3 mb-8">
          <div className="w-10 h-10 bg-blue-600 rounded-lg flex items-center justify-center text-white shadow-md shadow-blue-100">
            <Calculator className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-slate-800 leading-none">
              Analisis BMI
            </h1>
            <span className="text-[10px] font-bold text-blue-600 uppercase tracking-[0.2em] mt-1 block">
              Portal Guru SK KG BALAN
            </span>
          </div>
        </div>

        {/* Vertical Navigation */}
        <nav className="space-y-1 mb-8">
          <button 
            onClick={() => setActiveTab('dashboard')}
            className={cn(
              "w-full flex items-center gap-3 px-3 py-2 text-xs font-bold uppercase tracking-wider rounded-md transition-all",
              activeTab === 'dashboard' ? "bg-blue-50 text-blue-600 shadow-sm shadow-blue-50/50" : "text-slate-500 hover:bg-slate-50 hover:text-slate-700"
            )}
          >
            <BarChart3 className="w-4 h-4" />
            <span>Analisis & Statistik</span>
          </button>

          <button 
            onClick={() => setActiveTab('class-analysis')}
            className={cn(
              "w-full flex items-center gap-3 px-3 py-2 text-xs font-bold uppercase tracking-wider rounded-md transition-all",
              activeTab === 'class-analysis' ? "bg-blue-50 text-blue-600 shadow-sm shadow-blue-50/50" : "text-slate-500 hover:bg-slate-50 hover:text-slate-700"
            )}
          >
            <LayoutGrid className="w-4 h-4" />
            <span>Analisis Kelas</span>
          </button>

          <button 
            onClick={() => setActiveTab('list')}
            className={cn(
              "w-full flex items-center gap-3 px-3 py-2 text-xs font-bold uppercase tracking-wider rounded-md transition-all",
              activeTab === 'list' ? "bg-blue-50 text-blue-600 shadow-sm shadow-blue-50/50" : "text-slate-500 hover:bg-slate-50 hover:text-slate-700"
            )}
          >
            <TableIcon className="w-4 h-4" />
            <span>Senarai Murid</span>
          </button>

          <button 
            onClick={() => setActiveTab('bulk')}
            className={cn(
              "w-full flex items-center gap-3 px-3 py-2 text-xs font-bold uppercase tracking-wider rounded-md transition-all",
              activeTab === 'bulk' ? "bg-blue-50 text-blue-600 shadow-sm shadow-blue-50/50" : "text-slate-500 hover:bg-slate-50 hover:text-slate-700"
            )}
          >
            <Plus className="w-4 h-4" />
            <span>Kemas Kini Pukal</span>
          </button>
        </nav>

        <div className="mb-4">
          <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-[0.2em] mb-4 pl-1">Pendaftaran</label>
          <form onSubmit={handleAddStudent} className="space-y-4">
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1.5 ml-0.5">Nama Murid</label>
            <input 
              type="text" 
              required
              placeholder="Cth: Ahmad Razak"
              value={formData.name}
              onChange={e => setFormData({ ...formData, name: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all outline-none text-sm placeholder:text-slate-400"
            />
          </div>
          
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1.5 ml-0.5">Jantina</label>
              <select 
                value={formData.gender}
                onChange={e => setFormData({ ...formData, gender: e.target.value as 'L' | 'P' })}
                className="w-full px-3 py-2 bg-slate-100/50 border border-slate-200 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all outline-none text-sm"
              >
                <option value="L">Lelaki</option>
                <option value="P">Perempuan</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1.5 ml-0.5">Umur (Tahun)</label>
              <input 
                type="number" 
                required
                min="5"
                max="19"
                placeholder="12"
                value={formData.age}
                onChange={e => setFormData({ ...formData, age: e.target.value })}
                className="w-full px-3 py-2 bg-slate-100/50 border border-slate-200 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all outline-none text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1.5 ml-0.5">Kelas</label>
            <input 
              type="text" 
              required
              placeholder="Cth: 1 Amanah"
              value={formData.studentClass}
              onChange={e => setFormData({ ...formData, studentClass: e.target.value })}
              className="w-full px-3 py-2 bg-slate-100/50 border border-slate-200 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all outline-none text-sm placeholder:text-slate-400"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1.5 ml-0.5">Berat (kg)</label>
              <input 
                type="number" 
                step="0.1"
                required
                placeholder="65.0"
                value={formData.weight}
                onChange={e => setFormData({ ...formData, weight: e.target.value })}
                className="w-full px-3 py-2 bg-slate-100/50 border border-slate-200 rounded-md outline-none text-sm placeholder:text-slate-400"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1.5 ml-0.5">Tinggi (m)</label>
              <input 
                type="number" 
                step="0.01"
                required
                placeholder="1.70"
                value={formData.height}
                onChange={e => setFormData({ ...formData, height: e.target.value })}
                className="w-full px-3 py-2 bg-slate-100/50 border border-slate-200 rounded-md outline-none text-sm placeholder:text-slate-400"
              />
            </div>
          </div>
          <button 
            type="submit"
            className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2.5 rounded-md shadow-lg shadow-blue-100 transition-all text-sm mt-4 active:scale-[0.98]"
          >
            Simpan Rekod
          </button>
        </form>
      </div>

      <div className="mt-auto pt-6 border-t border-slate-100 space-y-3">
          <div className="relative">
            <input 
              type="file" 
              accept=".csv" 
              onChange={handleFileUpload}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
              title="Pilih fail CSV"
            />
            <button 
              className="flex items-center justify-center gap-2 w-full border border-blue-200 bg-blue-50 text-blue-600 py-2.5 rounded-md hover:bg-blue-100 text-[10px] font-bold uppercase tracking-wider transition-all"
            >
              <Upload className="w-3.5 h-3.5" />
              Muat Naik CSV
            </button>
          </div>
          
          <button 
            onClick={exportToCSV}
            className="flex items-center justify-center gap-2 w-full border border-slate-200 text-slate-600 py-2.5 rounded-md hover:bg-slate-50 text-[10px] font-bold uppercase tracking-wider transition-all active:scale-[0.98]"
          >
            <Download className="w-3.5 h-3.5" />
            Eksport ke CSV
          </button>
          
          <button 
            onClick={handleLogout}
            className="flex items-center justify-center gap-2 w-full border border-red-100 text-red-500 py-2.5 rounded-md hover:bg-red-50 text-[10px] font-bold uppercase tracking-wider transition-all active:scale-[0.98]"
          >
            <LogOut className="w-3.5 h-3.5" />
            Log Keluar
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-8 flex flex-col gap-6 overflow-y-auto">
        {activeTab === 'dashboard' ? (
          <motion.div 
            initial={{ opacity: 0, y: 10 }} 
            animate={{ opacity: 1, y: 0 }}
            className="space-y-6"
          >
            {/* Dashboard Header Stats */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
              <StatCard title="Jumlah Murid" value={stats.total} colorClass="bg-blue-500" labelColorClass="text-slate-400" />
              <StatCard title="Kurang Berat" value={stats.categoriesCount['Kurang Berat'] || 0} percentage={stats.total > 0 ? Math.round(((stats.categoriesCount['Kurang Berat'] || 0) / stats.total) * 100) : 0} colorClass="bg-sky-400" labelColorClass="text-sky-500" />
              <StatCard title="Berat Normal" value={stats.categoriesCount['Berat Normal'] || 0} percentage={stats.total > 0 ? Math.round(((stats.categoriesCount['Berat Normal'] || 0) / stats.total) * 100) : 0} colorClass="bg-emerald-500" labelColorClass="text-emerald-600" />
              <StatCard title="Berlebihan" value={(stats.categoriesCount['Berlebihan Berat'] || 0)} percentage={stats.total > 0 ? Math.round(((stats.categoriesCount['Berlebihan Berat'] || 0) / stats.total) * 100) : 0} colorClass="bg-amber-500" labelColorClass="text-amber-500" />
              <StatCard title="Obesiti" value={stats.categoriesCount['Obesiti'] || 0} percentage={stats.total > 0 ? Math.round(((stats.categoriesCount['Obesiti'] || 0) / stats.total) * 100) : 0} colorClass="bg-red-500" labelColorClass="text-red-500" />
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
              <Card className="xl:col-span-1" title="Analisis Taburan" icon={BarChart3}>
                <div className="flex flex-col h-full min-h-[350px]">
                  {stats.total > 0 ? (
                    <>
                      <div className="h-64 relative">
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie data={stats.chartData} cx="50%" cy="50%" innerRadius={65} outerRadius={85} paddingAngle={4} dataKey="value">
                              {stats.chartData.map((entry, index) => (
                                <Cell key={`cell-${index}`} fill={CATEGORY_COLORS[entry.name as BMICategory]} />
                              ))}
                            </Pie>
                            <RechartsTooltip contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.08)', fontSize: '11px' }} />
                          </PieChart>
                        </ResponsiveContainer>
                        <div className="absolute inset-0 flex flex-col items-center justify-center text-center pb-2 pointer-events-none">
                          <span className="text-3xl font-light text-slate-800">
                            {Math.round(((stats.categoriesCount['Berat Normal'] || 0) / stats.total) * 100 || 0)}%
                          </span>
                          <span className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">Normal</span>
                        </div>
                      </div>
                      <div className="mt-8 space-y-3 pb-4">
                        {(Object.keys(CATEGORY_COLORS) as BMICategory[]).map(cat => (
                          <div key={cat} className="flex justify-between items-center text-xs">
                            <div className="flex items-center gap-2">
                              <div className="w-2 h-2 rounded-full" style={{ backgroundColor: CATEGORY_COLORS[cat] }}></div>
                              <span className="text-slate-600">{cat}</span>
                            </div>
                            <span className="font-bold text-slate-800">{stats.categoriesCount[cat] || 0} Kes</span>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <div className="flex flex-col items-center justify-center flex-1 text-slate-300">
                      <BarChart3 className="w-12 h-12 mb-2 opacity-10" />
                      <p className="text-xs uppercase tracking-widest font-bold">Tiada Data</p>
                    </div>
                  )}
                </div>
              </Card>

              <Card className="xl:col-span-2" title="Rekod Terkini" headerAction={<button onClick={() => setActiveTab('list')} className="text-[10px] text-blue-600 font-bold uppercase hover:underline">Lihat Semua</button>}>
                 <div className="overflow-auto -mx-5 -my-5">
                   <table className="w-full text-left border-collapse">
                     <thead>
                       <tr className="text-[10px] uppercase font-bold text-slate-400 border-b border-slate-100 bg-slate-50/30">
                         <th className="px-5 py-3">Nama</th>
                         <th className="px-5 py-3 text-center">BMI</th>
                         <th className="px-5 py-3">Status</th>
                       </tr>
                     </thead>
                     <tbody className="text-xs divide-y divide-slate-50">
                       {filteredStudents.slice(0, 8).map(student => {
                         const m = latestMeasurements[student.id];
                         return (
                           <tr key={student.id} className="group hover:bg-slate-50 transition-colors">
                             <td className="px-5 py-3 font-medium text-slate-700">{student.name}</td>
                             <td className="px-5 py-3 text-center font-mono font-bold text-slate-800">{m?.bmi || '-'}</td>
                             <td className="px-5 py-3">
                                {m ? (
                                  <span 
                                    className="px-2 py-0.5 rounded-full text-[9px] font-bold uppercase"
                                    style={{ backgroundColor: `${CATEGORY_COLORS[m.category]}15`, color: CATEGORY_COLORS[m.category] }}
                                  >
                                    {m.category}
                                  </span>
                                ) : (
                                  <span className="text-slate-300 italic">Tiada Rekod</span>
                                )}
                             </td>
                           </tr>
                         );
                       })}
                       {filteredStudents.length === 0 && (
                          <tr><td colSpan={3} className="px-5 py-8 text-center text-slate-300 italic uppercase font-bold tracking-widest text-[10px]">Tiada rekod murid dijumpai</td></tr>
                       )}
                     </tbody>
                   </table>
                 </div>
              </Card>
            </div>
          </motion.div>
        ) : activeTab === 'class-analysis' ? (
          <motion.div 
            initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }}
            className="space-y-6"
          >
            <div className="flex items-center justify-between">
               <div>
                 <h2 className="text-2xl font-bold tracking-tight">Analisis Kesihatan Mengikut Kelas</h2>
                 <p className="text-sm text-slate-500">Ringkasan prestasi BMI bagi setiap kelas di SK KG BALAN.</p>
               </div>
               <div className="bg-emerald-50 text-emerald-700 px-4 py-2 rounded-lg border border-emerald-100 flex items-center gap-2">
                  <BarChart3 className="w-4 h-4" />
                  <span className="text-xs font-bold uppercase tracking-widest">Sistem Pintar Aktif</span>
               </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
               {Object.entries(stats.classStats).map(([className, classData]) => {
                 const typedData = classData as { total: number; normal: number };
                 const percentage = Math.round((typedData.normal / typedData.total) * 100);
                 return (
                   <div key={className}>
                     <Card title={`Kelas: ${className}`} icon={LayoutGrid}>
                       <div className="space-y-4">
                         <div className="flex justify-between items-end">
                         <div>
                           <p className="text-3xl font-light text-slate-800">{percentage}%</p>
                           <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Berat Normal</p>
                         </div>
                         <div className="text-right text-xs text-slate-500">
                           <p>Jumlah: <strong>{typedData.total}</strong></p>
                           <p>Normal: <strong>{typedData.normal}</strong></p>
                         </div>
                       </div>
                       <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                         <div className="h-full bg-emerald-500" style={{ width: `${percentage}%` }}></div>
                       </div>
                       <p className="text-[10px] text-slate-400 italic">
                         {percentage >= 80 ? "Tahap kesihatan kelas yang cemerlang!" : percentage >= 50 ? "Tahap kesihatan kelas memuaskan." : "Perlukan lebih perhatian untuk kesihatan kelas."}
                       </p>
                     </div>
                   </Card>
                 </div>
               );
             })}
               {Object.keys(stats.classStats).length === 0 && (
                 <div className="col-span-full py-20 text-center bg-white rounded-xl border border-dashed border-slate-200">
                    <LayoutGrid className="w-12 h-12 text-slate-200 mx-auto mb-3" />
                    <p className="text-sm text-slate-400">Tiada data kelas untuk dipaparkan.</p>
                 </div>
               )}
            </div>
          </motion.div>
        ) : activeTab === 'list' ? (
          <motion.div 
            initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
            className="flex-1 min-h-0"
          >
            <Card 
              className="h-full border-none shadow-xl" 
              title="Senarai Lengkap Murid" 
              headerAction={
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-slate-400" />
                  <input 
                    type="text" placeholder="Cari murid atau kelas..." value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    className="pl-8 pr-3 py-1 bg-white border border-slate-200 rounded text-[10px] w-64 outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              }
            >
              <div className="overflow-auto -mx-5 -my-5 h-full">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-white z-10 shadow-sm shadow-slate-100">
                    <tr className="text-[10px] uppercase font-bold text-slate-400 border-b border-slate-100">
                      <th className="px-5 py-3">Nama Murid</th>
                      <th className="px-5 py-3 text-center">Jantina</th>
                      <th className="px-5 py-3 text-center">Umur</th>
                      <th className="px-5 py-3">Kelas</th>
                      <th className="px-5 py-3 text-center">BMI</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Tindakan</th>
                    </tr>
                  </thead>
                  <tbody className="text-xs divide-y divide-slate-50">
                    {filteredStudents.map(student => {
                      const m = latestMeasurements[student.id];
                      return (
                        <tr key={student.id} className="group hover:bg-blue-50/30 transition-all cursor-pointer" onClick={() => setSelectedStudent(student)}>
                          <td className="px-5 py-4 font-bold text-slate-800">{student.name}</td>
                          <td className="px-5 py-4 text-center text-slate-500">{student.gender === 'L' ? 'L' : 'P'}</td>
                          <td className="px-5 py-4 text-center text-slate-500">{student.age} thn</td>
                          <td className="px-5 py-4 font-medium text-slate-600">{student.studentClass}</td>
                          <td className="px-5 py-4 text-center font-bold text-slate-900">{m?.bmi || '-'}</td>
                          <td className="px-5 py-4">
                            {m ? (
                              <span 
                                className="px-2.5 py-1 rounded-full text-[9px] font-bold uppercase tracking-wider"
                                style={{ backgroundColor: `${CATEGORY_COLORS[m.category]}15`, color: CATEGORY_COLORS[m.category] }}
                              >
                                {m.category}
                              </span>
                            ) : '-'}
                          </td>
                          <td className="px-5 py-4 text-right">
                            <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity" onClick={e => e.stopPropagation()}>
                              {m && (
                                <button 
                                  onClick={() => generatePDFSlip(student, m)}
                                  className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-all"
                                  title="Cetak Slip"
                                >
                                  <Printer className="w-4 h-4" />
                                </button>
                              )}
                              <button 
                                onClick={() => deleteStudent(student.id)}
                                className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-md transition-all"
                                title="Padam Murid"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                              <ChevronRight className="w-4 h-4 text-slate-300" />
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {filteredStudents.length === 0 && (
                      <tr><td colSpan={7} className="px-5 py-20 text-center text-slate-300 uppercase font-bold tracking-widest text-xs">Tiada murid dijumpai</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          </motion.div>
        ) : (
           <motion.div 
             initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }}
             className="max-w-5xl mx-auto w-full space-y-6"
           >
              <div className="flex items-center justify-between mb-2">
                 <div>
                   <h2 className="text-2xl font-bold tracking-tight">Kemas Kini Pukal (Bulk Entry)</h2>
                   <p className="text-sm text-slate-500">Masukkan data timbangan untuk semua murid dalam satu halaman.</p>
                 </div>
              </div>
              <Card title="Hamparan Timbangan" icon={TableIcon}>
                 <div className="overflow-x-auto -mx-5 -my-5">
                    <table className="w-full text-left border-collapse">
                       <thead>
                         <tr className="text-[10px] uppercase font-bold text-slate-400 border-b border-slate-100 bg-slate-50/50">
                           <th className="px-5 py-3">Nama Murid</th>
                           <th className="px-5 py-3">Kelas</th>
                           <th className="px-5 py-3 w-32">Berat (kg)</th>
                           <th className="px-5 py-3 w-32">Tinggi (m)</th>
                           <th className="px-5 py-3 text-right">Tindakan</th>
                         </tr>
                       </thead>
                       <tbody className="divide-y divide-slate-100">
                          {filteredStudents.map(student => {
                             const m = latestMeasurements[student.id];
                             return (
                               <tr key={student.id} className="hover:bg-slate-50/50 transition-colors">
                                  <td className="px-5 py-3 text-sm font-medium">{student.name}</td>
                                  <td className="px-5 py-3 text-xs text-slate-500">{student.studentClass}</td>
                                  <td className="px-5 py-3">
                                     <input 
                                       type="number" step="0.1" placeholder={m?.weight?.toString() || "0.0"}
                                       className="w-full px-2 py-1.5 border border-slate-200 rounded text-sm focus:ring-1 focus:ring-blue-500 outline-none"
                                       id={`w-${student.id}`}
                                     />
                                  </td>
                                  <td className="px-5 py-3">
                                     <input 
                                       type="number" step="0.01" placeholder={m?.height?.toString() || "0.0"}
                                       className="w-full px-2 py-1.5 border border-slate-200 rounded text-sm focus:ring-1 focus:ring-blue-500 outline-none"
                                       id={`h-${student.id}`}
                                     />
                                  </td>
                                  <td className="px-5 py-3 text-right">
                                     <button 
                                       onClick={async () => {
                                          const wInput = document.getElementById(`w-${student.id}`) as HTMLInputElement;
                                          const hInput = document.getElementById(`h-${student.id}`) as HTMLInputElement;
                                          const w = parseFloat(wInput.value);
                                          const h = parseFloat(hInput.value);
                                          if (isNaN(w) || isNaN(h) || h <= 0) return alert("Masukkan nilai berat dan tinggi yang sah.");
                                          
                                          const { bmi, category } = calculateBMI(w, h, student.age, student.gender);
                                          const measurementId = crypto.randomUUID();
                                          await setDoc(doc(db, 'measurements', measurementId), {
                                            id: measurementId, studentId: student.id, weight: w, height: h, bmi, category, date: Date.now(), ownerId: auth.currentUser!.uid
                                          });
                                          wInput.value = ''; hInput.value = '';
                                          alert(`Rekod ${student.name} berjaya dikemas kini.`);
                                       }}
                                       className="bg-blue-600 text-white text-[10px] font-bold px-3 py-1.5 rounded hover:bg-blue-700 uppercase tracking-widest transition-colors"
                                     >
                                        Simpan
                                     </button>
                                  </td>
                               </tr>
                             )
                          })}
                       </tbody>
                    </table>
                 </div>
              </Card>
           </motion.div>
        )}
      </main>

      {/* Student Detail Modal (History & AI) */}
      <AnimatePresence>
        {selectedStudent && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
             <motion.div 
               initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }}
               className="bg-white w-full max-w-4xl max-h-[90vh] rounded-2xl shadow-2xl overflow-hidden flex flex-col"
             >
                <div className="p-6 bg-slate-900 text-white flex justify-between items-center shrink-0">
                   <div className="flex items-center gap-4">
                      <div className="w-12 h-12 bg-blue-600 rounded-xl flex items-center justify-center text-xl font-bold">
                         {selectedStudent.name[0].toUpperCase()}
                      </div>
                      <div>
                        <h3 className="text-xl font-bold">{selectedStudent.name}</h3>
                        <p className="text-xs text-slate-400 uppercase tracking-widest">{selectedStudent.studentClass} • {selectedStudent.age} Tahun • {selectedStudent.gender === 'L' ? 'Lelaki' : 'Perempuan'}</p>
                      </div>
                   </div>
                   <button onClick={() => setSelectedStudent(null)} className="p-2 hover:bg-white/10 rounded-full transition-colors text-slate-400 hover:text-white">
                      <Plus className="w-6 h-6 rotate-45" />
                   </button>
                </div>

                <div className="flex-1 overflow-y-auto p-8 grid grid-cols-1 lg:grid-cols-2 gap-8">
                   <div className="space-y-6">
                      <div className="flex items-center justify-between">
                         <h4 className="font-bold text-slate-800 flex items-center gap-2">
                            <History className="w-4 h-4 text-blue-500" />
                            Sejarah Timbangan
                         </h4>
                      </div>
                      <div className="space-y-3">
                         {measurements.filter(m => m.studentId === selectedStudent.id).sort((a,b) => b.date - a.date).map((m, idx) => (
                           <div key={m.id} className={cn("p-4 rounded-xl border transition-all", idx === 0 ? "bg-blue-50 border-blue-100 shadow-sm" : "bg-slate-50 border-slate-100 opacity-70")}>
                               <div className="flex justify-between items-start mb-2">
                                  <span className="text-[10px] font-bold text-slate-400 uppercase">{new Date(m.date).toLocaleDateString()}</span>
                                  <span className="px-2 py-0.5 rounded-full text-[9px] font-bold uppercase" style={{ backgroundColor: `${CATEGORY_COLORS[m.category]}20`, color: CATEGORY_COLORS[m.category] }}>{m.category}</span>
                               </div>
                               <div className="grid grid-cols-3 gap-4">
                                  <div><p className="text-[10px] text-slate-500 uppercase font-bold mb-0.5">Berat</p><p className="text-sm font-bold text-slate-800">{m.weight}kg</p></div>
                                  <div><p className="text-[10px] text-slate-500 uppercase font-bold mb-0.5">Tinggi</p><p className="text-sm font-bold text-slate-800">{m.height}m</p></div>
                                  <div><p className="text-[10px] text-slate-500 uppercase font-bold mb-0.5">BMI</p><p className="text-sm font-bold text-blue-600">{m.bmi}</p></div>
                               </div>
                               {m.advice && (
                                 <div className="mt-3 pt-3 border-t border-blue-100">
                                    <p className="text-[10px] text-blue-600 font-bold uppercase mb-1 flex items-center gap-1"><BrainCircuit className="w-3 h-3" /> Nasihat AI</p>
                                    <p className="text-xs text-slate-600 leading-relaxed italic">"{m.advice.substring(0, 150)}..."</p>
                                 </div>
                               )}
                               <div className="mt-4 flex gap-2">
                                  <button onClick={() => generatePDFSlip(selectedStudent, m)} className="flex-1 bg-white border border-slate-200 py-1.5 rounded text-[10px] font-bold uppercase hover:bg-slate-50 transition-colors flex items-center justify-center gap-1">
                                     <Printer className="w-3 h-3" /> Slip PDF
                                  </button>
                                  {!m.advice && (
                                    <button 
                                      onClick={() => generateAIAdvice(selectedStudent, m)} 
                                      disabled={isAIGenerating}
                                      className="flex-1 bg-blue-600 text-white py-1.5 rounded text-[10px] font-bold uppercase hover:bg-blue-700 disabled:opacity-50 transition-colors flex items-center justify-center gap-1"
                                    >
                                       {isAIGenerating ? "Menjana..." : <><BrainCircuit className="w-3 h-3" /> Jana Nasihat</>}
                                    </button>
                                  )}
                               </div>
                           </div>
                         ))}
                         {measurements.filter(m => m.studentId === selectedStudent.id).length === 0 && (
                           <div className="text-center py-10 text-slate-400 italic text-sm">Tiada rekod timbangan dijumpai.</div>
                         )}
                      </div>
                   </div>

                   <div className="space-y-6">
                      <h4 className="font-bold text-slate-800 flex items-center gap-2">
                         <BrainCircuit className="w-4 h-4 text-emerald-500" />
                         Maklum Balas Terkini
                      </h4>
                      {measurements.filter(m => m.studentId === selectedStudent.id && m.advice).length > 0 ? (
                        <div className="bg-emerald-50 border border-emerald-100 p-6 rounded-2xl relative">
                           <div className="absolute -top-3 -left-3 w-8 h-8 bg-emerald-500 text-white rounded-full flex items-center justify-center shadow-lg border-2 border-white">
                              <BrainCircuit className="w-4 h-4" />
                           </div>
                           <p className="text-sm text-emerald-900 leading-relaxed italic">
                              {measurements.filter(m => m.studentId === selectedStudent.id && m.advice).sort((a,b) => b.date - a.date)[0].advice}
                           </p>
                           <div className="mt-4 flex justify-end">
                              <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-widest">Digerakkan oleh PAUD AI (Gemini Flash)</span>
                           </div>
                        </div>
                      ) : (
                        <div className="flex flex-col items-center justify-center py-20 bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                           <BrainCircuit className="w-12 h-12 text-slate-200 mb-4" />
                           <p className="text-sm text-slate-400 text-center max-w-[250px]">Sila jana nasihat kesihatan melalui butang "Jana Nasihat" pada sejarah timbangan.</p>
                        </div>
                      )}

                      <div className="bg-slate-900 text-white p-6 rounded-2xl">
                         <h5 className="text-[10px] font-bold text-blue-400 uppercase tracking-widest mb-4">Graf Aliran BMI</h5>
                         <div className="h-40 flex items-end gap-1 px-2">
                            {measurements.filter(m => m.studentId === selectedStudent.id).sort((a,b) => a.date - b.date).slice(-10).map((m, i) => (
                              <div key={m.id} className="flex-1 bg-blue-500/20 group relative" style={{ height: `${(m.bmi / 40) * 100}%` }}>
                                 <div className="absolute bottom-0 w-full bg-blue-500 rounded-t-sm transition-all group-hover:bg-blue-400" style={{ height: '100%' }}></div>
                                 <div className="opacity-0 group-hover:opacity-100 absolute -top-8 left-1/2 -translate-x-1/2 bg-white text-slate-900 text-[10px] font-bold px-1.5 py-0.5 rounded shadow-xl whitespace-nowrap z-10 transition-all">
                                    {m.bmi}
                                 </div>
                              </div>
                            ))}
                         </div>
                         <div className="flex justify-between mt-2 text-[8px] text-slate-500 font-bold uppercase tracking-widest">
                            <span>Mula</span>
                            <span>Terkini</span>
                         </div>
                      </div>
                   </div>
                </div>
             </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
