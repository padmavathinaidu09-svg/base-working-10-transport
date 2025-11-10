import React, { useState, useContext, createContext, useEffect, useMemo, ReactNode, useRef } from 'react';
import { Truck, Driver, Customer, Load, LoadStatus, MaterialEntry, MaterialSale, CustomerPayment, Expense } from './types';
import { GoogleGenAI, Modality, Blob, LiveServerMessage } from '@google/genai';

// Augment the window object for jsPDF libraries and Speech Recognition
declare global {
    interface Window {
        jspdf: any;
        SpeechRecognition: any;
        webkitSpeechRecognition: any;
    }
}

// --- AUDIO UTILITIES (for AI Chat TTS & Live API) ---
const encode = (bytes: Uint8Array) => {
  let binary = '';
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
};

const decode = (base64: string) => {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
};

async function decodeAudioData(
  data: Uint8Array,
  ctx: AudioContext,
  sampleRate: number,
  numChannels: number,
): Promise<AudioBuffer> {
  const dataInt16 = new Int16Array(data.buffer);
  const frameCount = dataInt16.length / numChannels;
  const buffer = ctx.createBuffer(numChannels, frameCount, sampleRate);

  for (let channel = 0; channel < numChannels; channel++) {
    const channelData = buffer.getChannelData(channel);
    for (let i = 0; i < frameCount; i++) {
      channelData[i] = dataInt16[i * numChannels + channel] / 32768.0;
    }
  }
  return buffer;
}


// --- CONSTANTS ---
const MATERIAL_OPTIONS = [
    '20mm',
    '40mm',
    '20mm Special',
    '40mm Special',
    'Crushed Rocks',
    'Ply Ash Bricks',
    'Erra Etuka',
    'ACC Bricks',
    'ACC Bricks (5 inch width)',
    'ACC Bricks (8 inch width)',
];

const EXPENSE_CATEGORIES = ['Diesel', 'Fastag', 'Driver Advance', 'Tolls', 'Maintenance', 'Food', 'Other'];


// --- TYPE DEFINITIONS ---
type Page =
  | { name: 'dashboard' }
  | { name: 'loads' }
  | { name: 'add-load'; loadId?: string }
  | { name: 'customers' }
  | { name: 'customer-detail'; customerId: string }
  | { name: 'add-customer' }
  | { name: 'drivers' }
  | { name: 'driver-detail'; driverId: string }
  | { name: 'add-driver' }
  | { name: 'trucks' }
  | { name: 'truck-detail'; truckId: string }
  | { name: 'add-truck' }
  | { name: 'materials' }
  | { name: 'add-material' }
  | { name: 'material-entry-detail'; materialEntryId: string }
  | { name: 'select-material-for-sale' }
  | { name: 'add-material-sale'; materialEntryId: string };

type AppContextType = {
  trucks: Truck[];
  addTruck: (truck: Omit<Truck, 'id'>) => void;
  drivers: Driver[];
  addDriver: (driver: Omit<Driver, 'id'>) => void;
  customers: Customer[];
  addCustomer: (customer: Omit<Customer, 'id'>) => void;
  loads: Load[];
  addLoad: (load: Omit<Load, 'id'>) => void;
  updateLoad: (load: Load) => void;
  materials: MaterialEntry[];
  addMaterialEntry: (entry: Omit<MaterialEntry, 'id' | 'totalCost'>) => void;
  materialSales: MaterialSale[];
  addMaterialSale: (sale: Omit<MaterialSale, 'id' | 'totalSaleAmount'>) => void;
  updateMaterialSale: (sale: MaterialSale) => void;
  getTruckById: (id: string) => Truck | undefined;
  getDriverById: (id: string) => Driver | undefined;
  getCustomerById: (id: string) => Customer | undefined;
  getLoadById: (id: string) => Load | undefined;
  getMaterialEntryById: (id: string) => MaterialEntry | undefined;
  getSalesForMaterialEntry: (materialEntryId: string) => MaterialSale[];
};

// --- ICONS ---
const DashboardIcon = ({ active }: { active: boolean }) => (
  <svg xmlns="http://www.w3.org/2000/svg" className={`h-6 w-6 ${active ? 'text-blue-600' : 'text-gray-500'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
  </svg>
);

const LoadsIcon = ({ active }: { active: boolean }) => (
  <svg xmlns="http://www.w3.org/2000/svg" className={`h-6 w-6 ${active ? 'text-blue-600' : 'text-gray-500'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 7v10m16-5H4m16 5H4M4 7L12 3l8 4M4 17l8 4 8-4" />
  </svg>
);

const MaterialsIcon = ({ active }: { active: boolean }) => (
  <svg xmlns="http://www.w3.org/2000/svg" className={`h-6 w-6 ${active ? 'text-blue-600' : 'text-gray-500'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 8h14M5 8a2 2 0 110-4h14a2 2 0 110 4M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8m-9 4h4" />
  </svg>
);

const CustomersIcon = ({ active }: { active: boolean }) => (
  <svg xmlns="http://www.w3.org/2000/svg" className={`h-6 w-6 ${active ? 'text-blue-600' : 'text-gray-500'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
  </svg>
);

const DriversIcon = ({ active }: { active: boolean }) => (
  <svg xmlns="http://www.w3.org/2000/svg" className={`h-6 w-6 ${active ? 'text-blue-600' : 'text-gray-500'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
  </svg>
);

const TrucksIcon = ({ active }: { active: boolean }) => (
  <svg xmlns="http://www.w3.org/2000/svg" className={`h-6 w-6 ${active ? 'text-blue-600' : 'text-gray-500'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
     <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 18.5v-11c0-1.105.895-2 2-2h14c1.105 0 2 .895 2 2v11c0 1.105-.895 2-2 2h-1.333L19 21h-2l-1.333-2.5H8.333L7 21H5l-1.667-2.5H3c-1.105 0-2-.895-2-2zM3 14h18M3 9h18"></path>
  </svg>
);

const DownloadIcon = ({ className = "h-5 w-5 mr-2" }: { className?: string }) => (
    <svg xmlns="http://www.w3.org/2000/svg" className={className} viewBox="0 0 20 20" fill="currentColor">
        <path fillRule="evenodd" d="M3 17a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zm3.293-7.707a1 1 0 011.414 0L9 10.586V3a1 1 0 112 0v7.586l1.293-1.293a1 1 0 111.414 1.414l-3 3a1 1 0 01-1.414 0l-3-3a1 1 0 010-1.414z" clipRule="evenodd" />
    </svg>
);

const PhotosIcon = ({ className = "h-5 w-5" }: { className?: string }) => (
    <svg xmlns="http://www.w3.org/2000/svg" className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
    </svg>
);

const ReceivePaymentIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 mr-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" />
    </svg>
);

const HistoryIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 mr-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
);

const ChatIcon = ({ className = "h-6 w-6" }: { className?: string }) => (
    <svg xmlns="http://www.w3.org/2000/svg" className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
    </svg>
);

const MicrophoneIcon = ({ className = "h-6 w-6", isRecording }: { className?: string, isRecording?: boolean }) => (
    <svg xmlns="http://www.w3.org/2000/svg" className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
        {isRecording && <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2" className="animate-ping opacity-75" />}
    </svg>
);

const SpeakerIcon = ({ className = "h-5 w-5", isPlaying }: { className?: string, isPlaying?: boolean }) => (
    <svg xmlns="http://www.w3.org/2000/svg" className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
        {isPlaying ? (
            <>
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.536 8.464a5 5 0 010 7.072m2.828-9.9a9 9 0 010 12.728M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.536 8.464a5 5 0 010 7.072" className="animate-ping opacity-75" />
            </>
        ) : (
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.536 8.464a5 5 0 010 7.072M8.93 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h4.93l4.707-4.707C14.923 3.663 16 4.109 16 5v14c0 .891-1.077 1.337-1.707.707L8.93 15z" />
        )}
    </svg>
);

const LiveIcon = ({ className = "h-7 w-7" }: { className?: string }) => (
    <svg xmlns="http://www.w3.org/2000/svg" className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15.536 8.464a5 5 0 010 7.072m2.828-9.9a9 9 0 010 12.728M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" />
    </svg>
);

// --- PDF UTILITY ---
const downloadPdf = (title: string, headers: string[], data: (string|number)[][], filename: string, summary: string[] = []) => {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();
    
    doc.setFontSize(18);
    doc.text(title, 14, 22);

    if (summary.length > 0) {
        doc.setFontSize(11);
        doc.setTextColor(100);
        summary.forEach((line, index) => {
            doc.text(line, 14, 32 + (index * 6));
        });
    }

    (doc as any).autoTable({
        head: [headers],
        body: data,
        startY: summary.length > 0 ? 32 + (summary.length * 6) + 5 : 30,
        theme: 'grid',
        styles: { fontSize: 8 },
        headStyles: { fillColor: [22, 160, 133] }
    });

    const pageCount = doc.internal.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setFontSize(8);
        doc.setTextColor(150);
        const text = `Generated on ${new Date().toLocaleDateString()}`;
        doc.text(text, 14, doc.internal.pageSize.height - 10);
    }
    
    doc.save(`${filename}_${new Date().toISOString().split('T')[0]}.pdf`);
};


// --- HOOKS ---
function useLocalStorage<T,>(key: string, initialValue: T): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [storedValue, setStoredValue] = useState<T>(() => {
    try {
      const item = window.localStorage.getItem(key);
      return item ? JSON.parse(item) : initialValue;
    } catch (error) {
      console.error(error);
      return initialValue;
    }
  });

  const setValue: React.Dispatch<React.SetStateAction<T>> = (value) => {
    try {
      const valueToStore = value instanceof Function ? value(storedValue) : value;
      setStoredValue(valueToStore);
      window.localStorage.setItem(key, JSON.stringify(valueToStore));
    } catch (error) {
      console.error(error);
    }
  };

  return [storedValue, setValue];
}


// --- CONTEXT ---
const AppContext = createContext<AppContextType | null>(null);

const AppProvider = ({ children }: { children?: ReactNode }) => {
    const [trucks, setTrucks] = useLocalStorage<Truck[]>('trucks', [
      {id: 't1', number: 'MH-12-AB-1234', model: 'Tata 407', capacity: 10},
      {id: 't2', number: '1179', model: '2023', capacity: 18},
      {id: 't3', number: '6089', model: '2012', capacity: 28},
    ]);
    const [drivers, setDrivers] = useLocalStorage<Driver[]>('drivers', [
        {id: 'd1', name: 'Rajesh Kumar', phone: '9988776655', license: 'DL1234567890'},
        {id: 'd2', name: 'saribabu', phone: '636466486456', license: 'N/A'},
    ]);
    const [customers, setCustomers] = useLocalStorage<Customer[]>('customers', [{id: 'c1', name: 'ABC Transport Co', phone: '9876543210', isTemporary: false}]);
    const [loads, setLoads] = useLocalStorage<Load[]>('loads', [
        {
            id: 'l1',
            customerId: 'c1',
            driverId: 'd1',
            truckId: 't2',
            pickupLocation: 'vpm',
            deliveryLocation: 'khammam',
            pickupDateTime: '2025-11-14T05:05',
            deliveryDateTime: '',
            totalAmount: 25000,
            customerAdvance: 21997,
            customerPayments: [{ amount: 21997, date: '2025-11-14T05:05', method: 'Advance' }],
            driverWages: 3000,
            expenses: [
                { id: 'exp1', category: 'Diesel', amount: 8000 },
                { id: 'exp2', category: 'Driver Advance', amount: 1000 },
                { id: 'exp3', category: 'Fastag', amount: 700 },
                { id: 'exp4', category: 'Other', amount: 300 },
            ],
            status: LoadStatus.Active,
            commodity: 'chilly',
            weight: 8,
            notes: 'Handle with care',
            photos: [],
            driverPayments: [],
        },
        {
            id: 'l2',
            customerId: 'c1',
            driverId: 'd2',
            truckId: 't3',
            pickupLocation: 'vpm',
            deliveryLocation: 'mulugu',
            pickupDateTime: '2025-11-11T05:05',
            deliveryDateTime: '2025-11-12T18:00',
            totalAmount: 45000.00,
            customerAdvance: 19999.00,
            customerPayments: [{ amount: 19999.00, date: '2025-11-11T05:05', method: 'Advance' }],
            driverWages: 4000,
            expenses: [
                 { id: 'exp5', category: 'Diesel', amount: 10000 },
                 { id: 'exp6', category: 'Driver Advance', amount: 3999 },
                 { id: 'exp7', category: 'Fastag', amount: 800 },
                 { id: 'exp8', category: 'Other', amount: 500 },
            ],
            status: LoadStatus.Completed,
            commodity: 'mill',
            weight: 15,
            notes: '',
            photos: [],
            driverPayments: [],
        }
    ]);
    const [materials, setMaterials] = useLocalStorage<MaterialEntry[]>('materials', []);
    const [materialSales, setMaterialSales] = useLocalStorage<MaterialSale[]>('materialSales', []);

    useEffect(() => {
        const rawLoads = localStorage.getItem('loads');
        if (rawLoads) {
            const parsedLoads = JSON.parse(rawLoads);
            if (parsedLoads.length > 0 && parsedLoads[0].hasOwnProperty('dieselPrice')) {
                console.log("Migrating old load data structure...");
                const migratedLoads = parsedLoads.map((load: any) => {
                    if (!load.hasOwnProperty('dieselPrice')) return load; // Already migrated or new format

                    const newExpenses: Expense[] = [];
                    if (load.dieselPrice) newExpenses.push({ id: `exp-d-${load.id}`, category: 'Diesel', amount: load.dieselPrice });
                    if (load.driverAdvance) newExpenses.push({ id: `exp-da-${load.id}`, category: 'Driver Advance', amount: load.driverAdvance });
                    if (load.fastagCharges) newExpenses.push({ id: `exp-f-${load.id}`, category: 'Fastag', amount: load.fastagCharges });
                    if (load.otherExpenses) newExpenses.push({ id: `exp-o-${load.id}`, category: 'Other', amount: load.otherExpenses });

                    delete load.dieselPrice;
                    delete load.driverAdvance;
                    delete load.fastagCharges;
                    delete load.otherExpenses;
                    load.expenses = newExpenses;
                    return load;
                });
                setLoads(migratedLoads);
            }
        }
    }, []);

    const addTruck = (truck: Omit<Truck, 'id'>) => setTrucks(prev => [...prev, { ...truck, id: `t${Date.now()}` }]);
    const addDriver = (driver: Omit<Driver, 'id'>) => setDrivers(prev => [...prev, { ...driver, id: `d${Date.now()}` }]);
    const addCustomer = (customer: Omit<Customer, 'id'>) => setCustomers(prev => [...prev, { ...customer, id: `c${Date.now()}` }]);
    const addLoad = (load: Omit<Load, 'id'>) => setLoads(prev => [{ ...load, id: `l${Date.now()}`, driverPayments: [] }, ...prev].sort((a,b) => new Date(b.pickupDateTime).getTime() - new Date(a.pickupDateTime).getTime()));
    const updateLoad = (updatedLoad: Load) => setLoads(prev => prev.map(l => l.id === updatedLoad.id ? updatedLoad : l).sort((a,b) => new Date(b.pickupDateTime).getTime() - new Date(a.pickupDateTime).getTime()));
    
    const addMaterialEntry = (entry: Omit<MaterialEntry, 'id' | 'totalCost'>) => {
        const newEntry: MaterialEntry = {
            ...entry,
            id: `m${Date.now()}`,
            totalCost: entry.units * entry.unitCost,
        };
        setMaterials(prev => [newEntry, ...prev].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()));
    };

    const addMaterialSale = (sale: Omit<MaterialSale, 'id' | 'totalSaleAmount'>) => {
        const initialAmountPaid = sale.amountPaid || 0;
        const initialPayment: CustomerPayment | undefined = initialAmountPaid > 0 ? {
            amount: initialAmountPaid,
            date: sale.date,
            method: 'Initial Payment'
        } : undefined;

        const newSale: MaterialSale = {
            ...sale,
            id: `ms${Date.now()}`,
            totalSaleAmount: sale.unitsSold * sale.salePricePerUnit,
            payments: initialPayment ? [initialPayment] : [],
        };
        setMaterialSales(prev => [newSale, ...prev].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()));
    };
    const updateMaterialSale = (updatedSale: MaterialSale) => setMaterialSales(prev => prev.map(s => s.id === updatedSale.id ? updatedSale : s));
    
    const getTruckById = (id: string) => trucks.find(t => t.id === id);
    const getDriverById = (id: string) => drivers.find(d => d.id === id);
    const getCustomerById = (id: string) => customers.find(c => c.id === id);
    const getLoadById = (id: string) => loads.find(l => l.id === id);
    const getMaterialEntryById = (id: string) => materials.find(m => m.id === id);
    const getSalesForMaterialEntry = (materialEntryId: string) => materialSales.filter(s => s.materialEntryId === materialEntryId);


    const value = { trucks, addTruck, drivers, addDriver, customers, addCustomer, loads, addLoad, updateLoad, materials, addMaterialEntry, materialSales, addMaterialSale, updateMaterialSale, getTruckById, getDriverById, getCustomerById, getLoadById, getMaterialEntryById, getSalesForMaterialEntry };

    return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

const useAppContext = () => {
  const context = useContext(AppContext);
  if (!context) throw new Error("useAppContext must be used within an AppProvider");
  return context;
};

// --- UI HELPER COMPONENTS ---
const inputClasses = "w-full p-3 bg-white text-black border-2 border-gray-700 rounded-lg font-medium focus:outline-none focus:ring-2 focus:ring-blue-500 placeholder-gray-400";
const selectClasses = `${inputClasses} appearance-none`;
const labelClasses = "text-sm font-bold text-gray-600 mb-1 block";

const Layout = ({ title, children, showBackButton, onBack }: { title: ReactNode, children?: ReactNode, showBackButton?: boolean, onBack?: () => void }) => (
    <div className="flex flex-col min-h-screen">
        <header className="bg-white shadow-sm p-4 sticky top-0 z-10 flex items-center">
            {showBackButton && (
                <button onClick={onBack} className="mr-4 p-1 rounded-full hover:bg-gray-100">
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                    </svg>
                </button>
            )}
            <h1 className="text-2xl font-bold text-gray-800">{title}</h1>
        </header>
        <main className="overfloe-y-scroll flex-grow overflow-y-auto p-4 md:p-6 pb-24 bg-gray-50">
            {children}
        </main>
    </div>
);

const BottomNav = ({ currentPage, navigateTo }: { currentPage: string, navigateTo: (page: Page) => void }) => {
  const navItems = [
    { name: 'dashboard', label: 'Dashboard', icon: DashboardIcon },
    { name: 'loads', label: 'Loads', icon: LoadsIcon },
    { name: 'materials', label: 'Materials', icon: MaterialsIcon },
    { name: 'customers', label: 'Customers', icon: CustomersIcon },
    { name: 'drivers', label: 'Drivers', icon: DriversIcon },
    { name: 'trucks', label: 'Trucks', icon: TrucksIcon },
  ];

  return (
    <nav className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 shadow-lg flex justify-around p-2 z-20">
      {navItems.map(item => (
        <button key={item.name} onClick={() => navigateTo({ name: item.name as any })} className="flex flex-col items-center justify-center text-center w-1/6">
          <item.icon active={currentPage === item.name} />
          <span className={`text-xs mt-1 ${currentPage === item.name ? 'text-blue-600 font-semibold' : 'text-gray-600'}`}>
            {item.label}
          </span>
        </button>
      ))}
    </nav>
  );
};

const StatCard = ({ title, value, icon, trend }: { title: string; value: string; icon: ReactNode; trend?: 'up' | 'down' }) => (
  <div className="bg-white p-5 rounded-xl shadow-md flex flex-col justify-between">
    <div>
      <div className="flex items-center justify-between text-gray-500">
        <span className="font-semibold text-sm uppercase">{title}</span>
        {icon}
      </div>
      <p className="text-3xl font-bold text-gray-800 mt-2">{value}</p>
    </div>
    {trend && (
      <div className="mt-4 flex items-center">
        {trend === 'up' ? (
          <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-green-500" viewBox="0 0 20 20" fill="currentColor">
            <path fillRule="evenodd" d="M12 7a1 1 0 110-2h5a1 1 0 011 1v5a1 1 0 11-2 0V8.414l-4.293 4.293a1 1 0 01-1.414 0L8 10.414l-4.293 4.293a1 1 0 01-1.414-1.414l5-5a1 1 0 011.414 0L12 11.586l3.293-3.293a1 1 0 011.414 0z" clipRule="evenodd" />
          </svg>
        ) : (
          <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-red-500" viewBox="0 0 20 20" fill="currentColor">
            <path fillRule="evenodd" d="M12 13a1 1 0 100 2h5a1 1 0 001-1V9a1 1 0 10-2 0v2.586l-4.293-4.293a1 1 0 00-1.414 0L8 9.586 3.707 5.293a1 1 0 00-1.414 1.414l5 5a1 1 0 001.414 0L12 8.414l3.293 3.293A1 1 0 0012 13z" clipRule="evenodd" />
          </svg>
        )}
      </div>
    )}
  </div>
);


// --- PAGE COMPONENTS ---

const DashboardPage = () => {
    const { loads, customers, drivers, trucks } = useAppContext();
    const activeLoads = loads.filter(l => l.status === LoadStatus.Active).length;

    const pendingFromCustomers = useMemo(() => {
        return loads
            .filter(l => l.status !== LoadStatus.Cancelled)
            .reduce((acc, l) => acc + (l.totalAmount - l.customerAdvance), 0);
    }, [loads]);

    const owedToDrivers = useMemo(() => {
        return loads
            .filter(l => l.status !== LoadStatus.Cancelled)
            .reduce((acc, l) => {
                const balancePaid = (l.driverPayments || []).reduce((pAcc, p) => pAcc + p.amount, 0);
                const driverAdvance = (l.expenses || []).find(e => e.category === 'Driver Advance')?.amount || 0;
                return acc + (l.driverWages - driverAdvance - balancePaid);
            }, 0);
    }, [loads]);

    const formatCurrency = (amount: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(amount);

    return (
        <div>
            <p className="text-gray-600 mb-6">Overview of your transport business</p>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                <StatCard title="Active Loads" value={activeLoads.toString()} icon={<LoadsIcon active={false} />} />
                <StatCard title="Customers" value={customers.length.toString()} icon={<CustomersIcon active={false} />} />
                <StatCard title="Drivers" value={drivers.length.toString()} icon={<DriversIcon active={false} />} />
                <StatCard title="Trucks" value={trucks.length.toString()} icon={<TrucksIcon active={false} />} />
            </div>
            <h2 className="text-xl font-bold text-gray-800 mt-8 mb-4">Quick Stats</h2>
            <div className="space-y-4">
                <StatCard title="Pending from Customers" value={formatCurrency(pendingFromCustomers)} trend="up" icon={<span className="text-green-500 font-bold text-2xl">₹</span>} />
                <StatCard title="Owed to Drivers" value={formatCurrency(owedToDrivers)} trend="down" icon={<span className="text-red-500 font-bold text-2xl">₹</span>} />
            </div>
        </div>
    );
};

const TrucksPage = ({ navigateTo }: { navigateTo: (page: Page) => void }) => {
    const { trucks } = useAppContext();
    const [searchTerm, setSearchTerm] = useState('');
    const filteredTrucks = trucks.filter(t => t.number.toLowerCase().includes(searchTerm.toLowerCase()));

    const handleDownload = () => {
        const headers = ['Number', 'Model', 'Capacity (tons)'];
        const data = filteredTrucks.map(t => [t.number, t.model || 'N/A', t.capacity ? t.capacity.toFixed(2) : 'N/A']);
        downloadPdf('Trucks List', headers, data, 'trucks_list');
    };

    return (
        <div>
            <div className="flex justify-between items-center mb-4">
                <h2 className="text-lg font-semibold">{filteredTrucks.length} of {trucks.length} trucks</h2>
                <div className="flex space-x-2">
                    <button onClick={handleDownload} className="bg-gray-200 text-gray-700 font-bold py-2 px-4 rounded-lg shadow-sm hover:bg-gray-300 flex items-center">
                        <DownloadIcon /> PDF
                    </button>
                    <button onClick={() => navigateTo({ name: 'add-truck' })} className="bg-blue-600 text-white font-bold py-2 px-4 rounded-lg shadow-md hover:bg-blue-700">+ Add</button>
                </div>
            </div>
            <input type="text" placeholder="Search trucks..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)} className={inputClasses + " mb-4"} />
            <div className="space-y-3">
                {filteredTrucks.map(truck => (
                    <div key={truck.id} onClick={() => navigateTo({ name: 'truck-detail', truckId: truck.id })} className="bg-white p-4 rounded-xl shadow-md flex items-start space-x-4 cursor-pointer hover:bg-gray-50 transition-all duration-200">
                        <div className="bg-blue-100 p-3 rounded-lg"><TrucksIcon active={true} /></div>
                        <div>
                            <p className="font-bold text-lg text-gray-800">{truck.number}</p>
                            <p className="text-gray-600">{truck.model || 'N/A'}</p>
                            <p className="text-sm text-gray-500">Capacity: {truck.capacity ? `${truck.capacity.toFixed(2)} tons` : 'N/A'}</p>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
};

const TruckDetailPage = ({ truckId, navigateTo }: { truckId: string, navigateTo: (page: Page) => void }) => {
    const { getTruckById, loads, getCustomerById, getDriverById } = useAppContext();
    const truck = getTruckById(truckId);
    const [searchTerm, setSearchTerm] = useState('');
    const [dateRange, setDateRange] = useState({ start: '', end: '' });

    const truckLoads = useMemo(() => 
        loads.filter(load => load.truckId === truckId && load.status !== LoadStatus.Cancelled), 
        [loads, truckId]
    );

    const totalRevenue = useMemo(() => 
        truckLoads.reduce((sum, load) => sum + load.totalAmount, 0),
        [truckLoads]
    );

    const totalProfit = useMemo(() => 
        truckLoads.reduce((sum, load) => {
            const expenses = (load.expenses || []).reduce((s, e) => s + e.amount, 0);
            return sum + (load.totalAmount - expenses);
        }, 0),
        [truckLoads]
    );
    
    const filteredLoads = useMemo(() => 
        truckLoads.filter(load => {
            const textMatch = (load.commodity && load.commodity.toLowerCase().includes(searchTerm.toLowerCase())) ||
                load.pickupLocation.toLowerCase().includes(searchTerm.toLowerCase()) ||
                load.deliveryLocation.toLowerCase().includes(searchTerm.toLowerCase());
            if (!textMatch) return false;

            if (dateRange.start) {
                const loadDate = new Date(load.pickupDateTime);
                const startDate = new Date(dateRange.start);
                if (loadDate.setHours(0,0,0,0) < startDate.setHours(0,0,0,0)) return false;
            }
            if (dateRange.end) {
                const loadDate = new Date(load.pickupDateTime);
                const endDate = new Date(dateRange.end);
                if (loadDate.setHours(0,0,0,0) > endDate.setHours(0,0,0,0)) return false;
            }
            return true;
        }).sort((a,b) => new Date(b.pickupDateTime).getTime() - new Date(a.pickupDateTime).getTime()),
        [truckLoads, searchTerm, dateRange]
    );

    const formatCurrency = (amount: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(amount);

    const handleDownload = () => {
        if (!truck) return;
        const headers = ['Pickup', 'Delivery', 'Date', 'Customer', 'Driver', 'Price', 'Profit'];
        const data = filteredLoads.map(load => {
            const customer = getCustomerById(load.customerId);
            const driver = getDriverById(load.driverId);
            const totalExpenses = (load.expenses || []).reduce((s, e) => s + e.amount, 0);
            const profit = load.totalAmount - totalExpenses;
            return [
                load.pickupLocation,
                load.deliveryLocation,
                new Date(load.pickupDateTime).toLocaleDateString(),
                customer?.name || 'N/A',
                driver?.name || 'N/A',
                formatCurrency(load.totalAmount),
                formatCurrency(profit)
            ];
        });
        const summary = [
            `Total Loads: ${truckLoads.length}`,
            `Total Revenue: ${formatCurrency(totalRevenue)}`,
            `Total Profit: ${formatCurrency(totalProfit)}`
        ];
        downloadPdf(`Load History for Truck: ${truck.number}`, headers, data, `truck_${truck.number}_history`, summary);
    };

    if (!truck) return <div>Truck not found.</div>;

    return (
        <div>
            <div className="bg-white p-6 rounded-xl shadow-md mb-6 flex items-start space-x-4">
                <div className="bg-blue-100 p-4 rounded-lg"><TrucksIcon active={true} /></div>
                <div>
                    <h2 className="text-2xl font-bold text-gray-800">{truck.number}</h2>
                    <p className="text-gray-600">{truck.model}</p>
                    <p className="text-sm text-gray-500">Capacity: {truck.capacity ? `${truck.capacity.toFixed(2)} tons` : 'N/A'}</p>
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
                 <div className="bg-white p-4 rounded-lg shadow-sm text-center">
                    <p className="text-sm font-semibold text-gray-500 uppercase tracking-wider">Total Loads</p>
                    <p className="text-3xl font-bold text-gray-800 mt-1">{truckLoads.length}</p>
                </div>
                <div className="bg-white p-4 rounded-lg shadow-sm text-center">
                    <p className="text-sm font-semibold text-gray-500 uppercase tracking-wider">Total Revenue</p>
                    <p className="text-3xl font-bold text-blue-600 mt-1">{formatCurrency(totalRevenue)}</p>
                </div>
                <div className="bg-green-100 border border-green-200 p-4 rounded-lg shadow-sm text-center">
                    <p className="text-sm font-semibold text-green-800 uppercase tracking-wider">Total Profit</p>
                    <p className="text-3xl font-bold text-green-600 mt-1">{formatCurrency(totalProfit)}</p>
                </div>
            </div>

            <div className="flex justify-between items-center mb-4">
                <h3 className="text-xl font-bold text-gray-800">Load History</h3>
                <button onClick={handleDownload} className="bg-gray-200 text-gray-700 font-bold py-2 px-4 rounded-lg shadow-sm hover:bg-gray-300 flex items-center">
                    <DownloadIcon /> PDF
                </button>
            </div>
            <div className="p-4 bg-gray-50 rounded-lg mb-4 border space-y-4">
                <input 
                    type="text" 
                    placeholder="Search by goods, from/to location..." 
                    value={searchTerm} 
                    onChange={e => setSearchTerm(e.target.value)} 
                    className={inputClasses} 
                />
                <div className="grid grid-cols-2 gap-4">
                    <div>
                        <label className={labelClasses}>From Date</label>
                        <input type="date" value={dateRange.start} onChange={e => setDateRange(prev => ({ ...prev, start: e.target.value }))} className={inputClasses} />
                    </div>
                    <div>
                        <label className={labelClasses}>To Date</label>
                        <input type="date" value={dateRange.end} onChange={e => setDateRange(prev => ({ ...prev, end: e.target.value }))} className={inputClasses} />
                    </div>
                </div>
            </div>
            <div className="space-y-4">
                {filteredLoads.length > 0 ? filteredLoads.map(load => {
                    const customer = getCustomerById(load.customerId);
                    const driver = getDriverById(load.driverId);
                    const totalExpenses = (load.expenses || []).reduce((s, e) => s + e.amount, 0);
                    const profit = load.totalAmount - totalExpenses;
                    return (
                        <div key={load.id} className="bg-white p-4 rounded-xl shadow-md">
                            <div className="flex justify-between items-start">
                                <div>
                                    <p className="font-bold text-gray-800">{load.pickupLocation} ➞ {load.deliveryLocation}</p>
                                    <p className="text-sm text-gray-500">{new Date(load.pickupDateTime).toLocaleDateString()}</p>
                                </div>
                                 <span className={`px-3 py-1 text-xs font-semibold rounded-full ${
                                    load.status === LoadStatus.Active ? 'bg-blue-100 text-blue-800' : 
                                    load.status === LoadStatus.Completed ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-800'
                                }`}>{load.status}</span>
                            </div>
                            <div className="mt-4 border-t pt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                                <div><p className="font-semibold text-gray-500">Customer</p><p className="text-gray-800">{customer?.name || 'N/A'}</p></div>
                                <div><p className="font-semibold text-gray-500">Driver</p><p className="text-gray-800">{driver?.name || 'N/A'}</p></div>
                                {load.commodity && <div><p className="font-semibold text-gray-500">Goods</p><p className="text-gray-800">{load.commodity}</p></div>}
                                {load.weight && <div><p className="font-semibold text-gray-500">Weight</p><p className="text-gray-800">{load.weight} tons</p></div>}
                                <div className="mt-2 col-span-2 grid grid-cols-2 gap-2">
                                    <div className="bg-blue-50 p-2 rounded-md">
                                        <p className="font-semibold text-gray-500 text-xs">Deal Price</p>
                                        <p className="text-blue-800 font-bold">{formatCurrency(load.totalAmount)}</p>
                                    </div>
                                    <div className="bg-green-50 p-2 rounded-md">
                                        <p className="font-semibold text-gray-500 text-xs">Profit</p>
                                        <p className="text-green-600 font-bold">{formatCurrency(profit)}</p>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )
                }) : (
                    <p className="text-center text-gray-500 py-8">No loads found for this truck or search term.</p>
                )}
            </div>
        </div>
    );
};

const AddTruckPage = ({ navigateTo }: { navigateTo: (page: Page) => void }) => {
    const { addTruck } = useAppContext();
    const [number, setNumber] = useState('');
    const [model, setModel] = useState('');
    const [capacity, setCapacity] = useState('');

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!number) return;
        addTruck({ number, model, capacity: capacity ? parseFloat(capacity) : undefined });
        navigateTo({ name: 'trucks' });
    };

    return (
        <form onSubmit={handleSubmit} className="bg-white p-6 rounded-xl shadow-md space-y-6">
            <div>
                <label className={labelClasses} htmlFor="truck-number">Truck Number</label>
                <input id="truck-number" type="text" value={number} onChange={e => setNumber(e.target.value)} placeholder="e.g., MH-12-1234" className={inputClasses} required />
            </div>
            <div>
                <label className={labelClasses} htmlFor="model">Model (Optional)</label>
                <input id="model" type="text" value={model} onChange={e => setModel(e.target.value)} placeholder="e.g., Tata 407" className={inputClasses} />
            </div>
            <div>
                <label className={labelClasses} htmlFor="capacity">Capacity (tons) (Optional)</label>
                <input id="capacity" type="number" step="0.01" value={capacity} onChange={e => setCapacity(e.target.value)} placeholder="e.g., 10.5" className={inputClasses} />
            </div>
            <button type="submit" className="w-full bg-blue-600 text-white font-bold py-3 px-4 rounded-lg shadow-md hover:bg-blue-700">Add Truck</button>
        </form>
    );
};

const DriversPage = ({ navigateTo }: { navigateTo: (page: Page) => void }) => {
    const { drivers } = useAppContext();
    const [searchTerm, setSearchTerm] = useState('');

    const filteredDrivers = drivers.filter(driver => 
        driver.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        driver.phone.toLowerCase().includes(searchTerm.toLowerCase())
    );

    const handleDownload = () => {
        const headers = ['Name', 'Phone', 'License'];
        const data = filteredDrivers.map(d => [d.name, d.phone, d.license || 'N/A']);
        downloadPdf('Drivers List', headers, data, 'drivers_list');
    };

    return (
        <div>
             <div className="flex justify-between items-center mb-4">
                <h2 className="text-lg font-semibold">{filteredDrivers.length} of {drivers.length} drivers</h2>
                <div className="flex space-x-2">
                    <button onClick={handleDownload} className="bg-gray-200 text-gray-700 font-bold py-2 px-4 rounded-lg shadow-sm hover:bg-gray-300 flex items-center">
                        <DownloadIcon /> PDF
                    </button>
                    <button onClick={() => navigateTo({ name: 'add-driver' })} className="bg-blue-600 text-white font-bold py-2 px-4 rounded-lg shadow-md hover:bg-blue-700">+ Add</button>
                </div>
            </div>
            <input type="text" placeholder="Search by name or phone..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)} className={inputClasses + " mb-4"} />
            <div className="space-y-3">
                {filteredDrivers.map(driver => (
                    <div key={driver.id} onClick={() => navigateTo({ name: 'driver-detail', driverId: driver.id })} className="bg-white p-4 rounded-xl shadow-md flex items-start space-x-4 cursor-pointer hover:bg-gray-50">
                        <div className="bg-blue-100 p-3 rounded-lg"><DriversIcon active={true} /></div>
                        <div>
                            <p className="font-bold text-lg text-gray-800">{driver.name}</p>
                            <p className="text-gray-600">{driver.phone}</p>
                            <p className="text-sm text-gray-500">License: {driver.license || 'N/A'}</p>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
};

const SettleDriverPaymentModal = ({ load, onClose, onSettle }: { load: Load, onClose: () => void, onSettle: (load: Load, amount: number, method: string) => void }) => {
    const [amount, setAmount] = useState('');
    const [method, setMethod] = useState('Cash');
    const balancePaid = (load.driverPayments || []).reduce((acc, p) => acc + p.amount, 0);
    const driverAdvance = (load.expenses || []).find(e => e.category === 'Driver Advance')?.amount || 0;
    const balance = load.driverWages - driverAdvance - balancePaid;
    const formatCurrency = (amount: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(amount);

    const handleSettle = () => {
        const paidAmount = parseFloat(amount);
        if (isNaN(paidAmount) || paidAmount <= 0) {
            alert("Please enter a valid amount.");
            return;
        }
        if (paidAmount > balance) {
            alert(`Payment cannot be more than the pending balance of ${formatCurrency(balance)}.`);
            return;
        }
        onSettle(load, paidAmount, method);
    };

    return (
        <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-50 p-4" onClick={onClose}>
            <div className="bg-white rounded-lg shadow-xl p-6 w-11/12 max-w-sm" onClick={e => e.stopPropagation()}>
                <h3 className="text-xl font-bold">Settle Driver Balance</h3>
                <p className="text-sm text-gray-500 mt-1">{load.pickupLocation} ➞ {load.deliveryLocation}</p>
                <div className="bg-red-50 border-l-4 border-red-400 p-3 rounded-r-lg my-4">
                    <p className="text-sm font-semibold text-red-800">Balance Due to Driver</p>
                    <p className="text-2xl font-bold text-red-600">{formatCurrency(balance)}</p>
                </div>
                <div>
                    <label className={labelClasses}>Payment Amount (₹)</label>
                    <input type="number" value={amount} onChange={e => setAmount(e.target.value)} max={balance} placeholder={`e.g., ${Math.round(balance)}`} className={inputClasses} autoFocus />
                </div>
                <div className="mt-4">
                    <label className={labelClasses}>Payment Method</label>
                    <select value={method} onChange={e => setMethod(e.target.value)} className={selectClasses}>
                        <option>Cash</option>
                        <option>PhonePe</option>
                        <option>Google Pay</option>
                        <option>Bank Transfer</option>
                        <option>Online</option>
                        <option>Other</option>
                    </select>
                </div>
                <div className="mt-6 flex flex-col space-y-2">
                    <button onClick={handleSettle} className="w-full bg-blue-600 text-white font-bold py-3 px-4 rounded-lg">Confirm Payment</button>
                    <button onClick={onClose} className="w-full text-center text-gray-600 hover:bg-gray-100 font-semibold py-2 rounded-lg">Cancel</button>
                </div>
            </div>
        </div>
    );
};

const DriverDetailPage = ({ driverId, navigateTo }: { driverId: string, navigateTo: (page: Page) => void }) => {
    const { getDriverById, loads, getCustomerById, getTruckById, updateLoad } = useAppContext();
    const driver = getDriverById(driverId);
    const [searchTerm, setSearchTerm] = useState('');
    const [dateRange, setDateRange] = useState({ start: '', end: '' });
    const [editingDriverLoadPayment, setEditingDriverLoadPayment] = useState<Load | null>(null);
    
    const driverLoads = useMemo(() => 
        loads.filter(load => load.driverId === driverId), 
        [loads, driverId]
    );
    
    const filteredLoads = useMemo(() =>
        driverLoads.filter(load => {
            const customer = getCustomerById(load.customerId);
            const truck = getTruckById(load.truckId);
            const search = searchTerm.toLowerCase();

            const textMatch = (
                load.pickupLocation.toLowerCase().includes(search) ||
                load.deliveryLocation.toLowerCase().includes(search) ||
                (customer && customer.name.toLowerCase().includes(search)) ||
                (truck && truck.number.toLowerCase().includes(search))
            );
            if (!textMatch) return false;

            if (dateRange.start) {
                const loadDate = new Date(load.pickupDateTime);
                const startDate = new Date(dateRange.start);
                if (loadDate.setHours(0,0,0,0) < startDate.setHours(0,0,0,0)) return false;
            }
            if (dateRange.end) {
                const loadDate = new Date(load.pickupDateTime);
                const endDate = new Date(dateRange.end);
                if (loadDate.setHours(0,0,0,0) > endDate.setHours(0,0,0,0)) return false;
            }
            return true;
        }).sort((a,b) => new Date(b.pickupDateTime).getTime() - new Date(a.pickupDateTime).getTime()), 
        [driverLoads, searchTerm, getCustomerById, getTruckById, dateRange]
    );

    const handleSettleDriverPayment = (load: Load, paidAmount: number, method: string) => {
        const newPayment = { amount: paidAmount, date: new Date().toISOString(), method };
        const updatedPayments = [...(load.driverPayments || []), newPayment];
        updateLoad({ ...load, driverPayments: updatedPayments });
        setEditingDriverLoadPayment(null);
    };

    const formatCurrency = (amount: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(amount);
    
    const totalWages = useMemo(() => driverLoads.reduce((acc, load) => acc + load.driverWages, 0), [driverLoads]);
    const totalOwed = useMemo(() =>
        driverLoads.reduce((acc, load) => {
            const balancePaid = (load.driverPayments || []).reduce((pAcc, p) => pAcc + p.amount, 0);
            const driverAdvance = (load.expenses || []).find(e => e.category === 'Driver Advance')?.amount || 0;
            return acc + (load.driverWages - driverAdvance - balancePaid);
        }, 0),
        [driverLoads]);
    
    const handleDownload = () => {
        if (!driver) return;
        const headers = ['Pickup', 'Delivery', 'Date', 'Customer', 'Truck', 'Status'];
        const data = filteredLoads.map(load => {
            const customer = getCustomerById(load.customerId);
            const truck = getTruckById(load.truckId);
            return [
                load.pickupLocation,
                load.deliveryLocation,
                new Date(load.pickupDateTime).toLocaleString(),
                customer?.name || 'N/A',
                truck?.number || 'N/A',
                load.status
            ];
        });
        const summary = [
            `Total Loads Carried: ${driverLoads.length}`,
            `Total Wages Earned: ${formatCurrency(totalWages)}`,
            `Total Amount Owed: ${formatCurrency(totalOwed)}`
        ];
        downloadPdf(`Load History for Driver: ${driver.name}`, headers, data, `driver_${driver.name}_history`, summary);
    };

    if (!driver) return <div>Driver not found.</div>;

    return (
        <div>
            <div className="bg-white p-6 rounded-xl shadow-md mb-6 flex items-start space-x-4">
                <div className="bg-blue-100 p-4 rounded-lg"><DriversIcon active={true} /></div>
                <div>
                    <h2 className="text-2xl font-bold text-gray-800">{driver.name}</h2>
                    <p className="text-gray-600">{driver.phone}</p>
                    <p className="text-sm text-gray-500">License: {driver.license || 'N/A'}</p>
                </div>
            </div>

            <div className="grid grid-cols-2 gap-4 mb-6">
                 <div className="bg-blue-50 border border-blue-200 p-4 rounded-lg text-center">
                    <p className="text-sm font-semibold text-blue-800 uppercase tracking-wider">Total Wages Earned</p>
                    <p className="text-2xl font-bold text-blue-600 mt-1">{formatCurrency(totalWages)}</p>
                </div>
                <div className="bg-red-50 border border-red-200 p-4 rounded-lg text-center">
                    <p className="text-sm font-semibold text-red-800 uppercase tracking-wider">Amount Owed</p>
                    <p className="text-2xl font-bold text-red-600 mt-1">{formatCurrency(totalOwed)}</p>
                </div>
            </div>

            <div className="flex justify-between items-center mb-4">
                <h3 className="text-xl font-bold text-gray-800">Load History</h3>
                <button onClick={handleDownload} className="bg-gray-200 text-gray-700 font-bold py-2 px-4 rounded-lg shadow-sm hover:bg-gray-300 flex items-center">
                    <DownloadIcon /> PDF
                </button>
            </div>
             <div className="p-4 bg-gray-50 rounded-lg mb-4 border space-y-4">
                <input type="text" placeholder="Search by location, customer, truck..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)} className={inputClasses} />
                 <div className="grid grid-cols-2 gap-4">
                    <div>
                        <label className={labelClasses}>From Date</label>
                        <input type="date" value={dateRange.start} onChange={e => setDateRange(prev => ({ ...prev, start: e.target.value }))} className={inputClasses} />
                    </div>
                    <div>
                        <label className={labelClasses}>To Date</label>
                        <input type="date" value={dateRange.end} onChange={e => setDateRange(prev => ({ ...prev, end: e.target.value }))} className={inputClasses} />
                    </div>
                </div>
            </div>
            <div className="space-y-4">
                {filteredLoads.length > 0 ? filteredLoads.map(load => {
                    const customer = getCustomerById(load.customerId);
                    const truck = getTruckById(load.truckId);
                    const balancePaid = (load.driverPayments || []).reduce((acc, p) => acc + p.amount, 0);
                    const driverAdvance = (load.expenses || []).find(e => e.category === 'Driver Advance')?.amount || 0;
                    const driverBalance = load.driverWages - driverAdvance - balancePaid;

                    return (
                        <div key={load.id} className="bg-white p-4 rounded-xl shadow-md">
                            <div className="flex justify-between items-start">
                                <div>
                                    <p className="font-bold text-gray-800">{load.pickupLocation} ➞ {load.deliveryLocation}</p>
                                    <p className="text-sm text-gray-500">{new Date(load.pickupDateTime).toLocaleString()}</p>
                                </div>
                                <span className={`px-3 py-1 text-xs font-semibold rounded-full ${
                                    load.status === LoadStatus.Active ? 'bg-blue-100 text-blue-800' : 
                                    load.status === LoadStatus.Completed ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
                                }`}>{load.status}</span>
                            </div>
                            <div className="mt-4 border-t pt-4 grid grid-cols-2 gap-4 text-sm">
                                <div><p className="font-semibold text-gray-500">Customer</p><p className="text-gray-800">{customer?.name || 'N/A'}</p></div>
                                <div><p className="font-semibold text-gray-500">Truck</p><p className="text-gray-800">{truck?.number || 'N/A'}</p></div>
                                <div><p className="font-semibold text-gray-500">Complete Wage</p><p className="text-gray-800 font-semibold">{formatCurrency(load.driverWages)}</p></div>
                                <div><p className="font-semibold text-gray-500">Advance Paid</p><p className="text-gray-800">{formatCurrency(driverAdvance)}</p></div>
                                
                                {driverBalance > 0.01 ? (
                                     <div className="col-span-2 p-2 rounded-md bg-red-50 cursor-pointer hover:bg-red-100" onClick={(e) => { e.stopPropagation(); setEditingDriverLoadPayment(load); }}>
                                        <p className="font-semibold text-gray-500">Balance Pending</p>
                                        <p className="font-bold text-lg text-red-600">{formatCurrency(driverBalance)}</p>
                                        <p className="text-xs text-red-500 mt-1">Click to Settle</p>
                                    </div>
                                ) : (
                                    <div className="col-span-2 p-2 rounded-md bg-green-50">
                                        <p className="font-semibold text-gray-500">Balance Cleared</p>
                                        {(load.driverPayments && load.driverPayments.length > 0) ? (
                                            <div className="text-xs text-gray-600 mt-1 space-y-1">
                                                {load.driverPayments.slice(-3).reverse().map((p, index) => (
                                                    <div key={index} className="flex justify-between items-center">
                                                        <span>Paid on {new Date(p.date).toLocaleDateString()} via {p.method || 'N/A'}</span>
                                                        <span className="font-semibold text-gray-800">{formatCurrency(p.amount)}</span>
                                                    </div>
                                                ))}
                                            </div>
                                        ) : (<p className="font-bold text-green-600 text-lg">₹0.00</p>)}
                                    </div>
                                )}
                            </div>
                        </div>
                    );
                }) : (
                    <p className="text-center text-gray-500 py-8">No loads found for this driver.</p>
                )}
            </div>
            {editingDriverLoadPayment && <SettleDriverPaymentModal load={editingDriverLoadPayment} onSettle={handleSettleDriverPayment} onClose={() => setEditingDriverLoadPayment(null)} />}
        </div>
    );
};

const AddDriverPage = ({ navigateTo }: { navigateTo: (page: Page) => void }) => {
    const { addDriver } = useAppContext();
    const [name, setName] = useState('');
    const [phone, setPhone] = useState('');
    const [license, setLicense] = useState('');

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!name || !phone) return;
        addDriver({ name, phone, license });
        navigateTo({ name: 'drivers' });
    };

    return (
        <form onSubmit={handleSubmit} className="bg-white p-6 rounded-xl shadow-md space-y-6">
            <div>
                <label className={labelClasses} htmlFor="driver-name">Driver Name</label>
                <input id="driver-name" type="text" value={name} onChange={e => setName(e.target.value)} placeholder="Enter driver name" className={inputClasses} required />
            </div>
            <div>
                <label className={labelClasses} htmlFor="phone">Phone Number</label>
                <input id="phone" type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="Enter phone number" className={inputClasses} required />
            </div>
            <div>
                <label className={labelClasses} htmlFor="license">License Number (Optional)</label>
                <input id="license" type="text" value={license} onChange={e => setLicense(e.target.value)} placeholder="Enter license number" className={inputClasses} />
            </div>
            <button type="submit" className="w-full bg-blue-600 text-white font-bold py-3 px-4 rounded-lg shadow-md hover:bg-blue-700">Add Driver</button>
        </form>
    );
};

const CustomersPage = ({ navigateTo }: { navigateTo: (page: Page) => void }) => {
    const { customers } = useAppContext();
    const [searchTerm, setSearchTerm] = useState('');
    
    const filteredCustomers = customers.filter(customer => 
        customer.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        customer.phone.toLowerCase().includes(searchTerm.toLowerCase())
    );

    const handleDownload = () => {
        const headers = ['Name', 'Phone', 'Type'];
        const data = filteredCustomers.map(c => [c.name, c.phone, c.isTemporary ? 'Temporary' : 'Regular']);
        downloadPdf('Customers List', headers, data, 'customers_list');
    };

    return (
        <div>
            <div className="flex justify-between items-center mb-4">
                <h2 className="text-lg font-semibold">{filteredCustomers.length} of {customers.length} customers</h2>
                <div className="flex space-x-2">
                    <button onClick={handleDownload} className="bg-gray-200 text-gray-700 font-bold py-2 px-4 rounded-lg shadow-sm hover:bg-gray-300 flex items-center">
                        <DownloadIcon /> PDF
                    </button>
                    <button onClick={() => navigateTo({ name: 'add-customer' })} className="bg-blue-600 text-white font-bold py-2 px-4 rounded-lg shadow-md hover:bg-blue-700">+ Add</button>
                </div>
            </div>
            <input type="text" placeholder="Search by name or phone..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)} className={inputClasses + " mb-4"} />
            <div className="space-y-3">
                {filteredCustomers.map(customer => (
                    <div key={customer.id} onClick={() => navigateTo({ name: 'customer-detail', customerId: customer.id })} className="bg-white p-4 rounded-xl shadow-md flex items-start space-x-4 cursor-pointer hover:bg-gray-50">
                        <div className="bg-blue-100 p-3 rounded-lg"><CustomersIcon active={true} /></div>
                        <div>
                            <p className="font-bold text-lg text-gray-800 flex items-center">{customer.name} {customer.isTemporary && <span className="ml-2 text-xs bg-gray-200 text-gray-700 font-semibold px-2 py-0.5 rounded-full">Temporary</span>}</p>
                            <p className="text-gray-600">{customer.phone}</p>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
};

const AddCustomerPage = ({ navigateTo }: { navigateTo: (page: Page) => void }) => {
    const { addCustomer } = useAppContext();
    const [name, setName] = useState('');
    const [phone, setPhone] = useState('');
    const [isTemporary, setIsTemporary] = useState(false);

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!name || !phone) return;
        addCustomer({ name, phone, isTemporary });
        navigateTo({ name: 'customers' });
    };

    return (
        <form onSubmit={handleSubmit} className="bg-white p-6 rounded-xl shadow-md space-y-6">
            <div>
                <label className={labelClasses} htmlFor="customer-name">Customer Name</label>
                <input id="customer-name" type="text" value={name} onChange={e => setName(e.target.value)} placeholder="Enter customer name" className={inputClasses} required />
            </div>
            <div>
                <label className={labelClasses} htmlFor="phone">Phone Number</label>
                <input id="phone" type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="Enter phone number" className={inputClasses} required />
            </div>
            <div className="flex items-center space-x-3 bg-gray-50 p-4 rounded-lg">
                <input id="is-temporary" type="checkbox" checked={isTemporary} onChange={e => setIsTemporary(e.target.checked)} className="h-5 w-5 rounded text-blue-600 focus:ring-blue-500 border-gray-300" />
                <div>
                    <label htmlFor="is-temporary" className="font-medium text-gray-700">Temporary Customer</label>
                    <p className="text-sm text-gray-500">Mark for one-time business</p>
                </div>
            </div>
            <button type="submit" className="w-full bg-blue-600 text-white font-bold py-3 px-4 rounded-lg shadow-md hover:bg-blue-700">Add Customer</button>
        </form>
    );
};

const CustomerDetailPage = ({ customerId, navigateTo }: { customerId: string, navigateTo: (page: Page) => void }) => {
    const { getCustomerById, loads, getDriverById, getTruckById, updateLoad, getLoadById, materialSales, getMaterialEntryById, updateMaterialSale } = useAppContext();
    const customer = getCustomerById(customerId);
    const [searchTerm, setSearchTerm] = useState('');
    const [dateRange, setDateRange] = useState({ start: '', end: '' });
    const [viewingLoad, setViewingLoad] = useState<Load | null>(null);
    const [isPhotoGalleryOpen, setIsPhotoGalleryOpen] = useState(false);
    const [selectedPhotos, setSelectedPhotos] = useState<Set<string>>(new Set());
    const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
    const [paymentAmount, setPaymentAmount] = useState('');
    const [paymentMethod, setPaymentMethod] = useState('Cash');
    const [editingLoadForPayment, setEditingLoadForPayment] = useState<Load | null>(null);
    const [editingSaleForPayment, setEditingSaleForPayment] = useState<MaterialSale | null>(null);

    const customerLoads = useMemo(() => loads.filter(load => load.customerId === customerId), [loads, customerId]);
    const customerSales = useMemo(() => materialSales.filter(sale => sale.customerId === customerId).sort((a,b) => new Date(b.date).getTime() - new Date(a.date).getTime()), [materialSales, customerId]);

    const filteredLoads = useMemo(() =>
        customerLoads.filter(load => {
            const driver = getDriverById(load.driverId);
            const truck = getTruckById(load.truckId);
            const search = searchTerm.toLowerCase();

            const textMatch = (
                load.pickupLocation.toLowerCase().includes(search) ||
                load.deliveryLocation.toLowerCase().includes(search) ||
                (driver && driver.name.toLowerCase().includes(search)) ||
                (truck && truck.number.toLowerCase().includes(search))
            );
            if (!textMatch) return false;

            if (dateRange.start) {
                const loadDate = new Date(load.pickupDateTime);
                const startDate = new Date(dateRange.start);
                if (loadDate.setHours(0,0,0,0) < startDate.setHours(0,0,0,0)) return false;
            }
            if (dateRange.end) {
                const loadDate = new Date(load.pickupDateTime);
                const endDate = new Date(dateRange.end);
                if (loadDate.setHours(0,0,0,0) > endDate.setHours(0,0,0,0)) return false;
            }
            return true;
        }).sort((a,b) => new Date(b.pickupDateTime).getTime() - new Date(a.pickupDateTime).getTime()), 
        [customerLoads, searchTerm, getDriverById, getTruckById, dateRange]
    );

    const totalBusinessFromLoads = useMemo(() => customerLoads.reduce((acc, load) => acc + load.totalAmount, 0), [customerLoads]);
    const totalBusinessFromSales = useMemo(() => customerSales.reduce((acc, sale) => acc + sale.totalSaleAmount, 0), [customerSales]);
    const totalBusiness = totalBusinessFromLoads + totalBusinessFromSales;
    
    const totalPaidOnLoads = useMemo(() => customerLoads.reduce((acc, load) => acc + load.customerAdvance, 0), [customerLoads]);
    const totalPaidOnSales = useMemo(() => customerSales.reduce((acc, sale) => acc + sale.amountPaid, 0), [customerSales]);
    const totalPaid = totalPaidOnLoads + totalPaidOnSales;
    
    const totalOwed = totalBusiness - totalPaid;

    const formatCurrency = (amount: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(amount);

    const allCustomerPhotosWithLoadId = useMemo(() => {
        return customerLoads.flatMap(load => (load.photos || []).map(photo => ({ photo, loadId: load.id })));
    }, [customerLoads]);

    const handlePhotoSelection = (photo: string) => {
        setSelectedPhotos(prev => {
            const newSet = new Set(prev);
            if (newSet.has(photo)) {
                newSet.delete(photo);
            } else {
                newSet.add(photo);
            }
            return newSet;
        });
    };

    const handleSelectAllPhotos = () => {
        if (selectedPhotos.size === allCustomerPhotosWithLoadId.length) {
            setSelectedPhotos(new Set());
        } else {
            setSelectedPhotos(new Set(allCustomerPhotosWithLoadId.map(p => p.photo)));
        }
    };

    const handleDeleteSelectedPhotos = () => {
        if (selectedPhotos.size === 0) return;
        if (!confirm(`Are you sure you want to delete ${selectedPhotos.size} selected photo(s)? This action cannot be undone.`)) return;
    
        const updates = new Map<string, string[]>(); // Map<loadId, newPhotosArray>
    
        selectedPhotos.forEach(selectedPhoto => {
            const photoInfo = allCustomerPhotosWithLoadId.find(p => p.photo === selectedPhoto);
            if (photoInfo && !updates.has(photoInfo.loadId)) {
                const originalLoad = getLoadById(photoInfo.loadId);
                updates.set(photoInfo.loadId, originalLoad?.photos?.slice() || []);
            }
        });
    
        selectedPhotos.forEach(selectedPhoto => {
            const photoInfo = allCustomerPhotosWithLoadId.find(p => p.photo === selectedPhoto);
            if (photoInfo) {
                const newPhotos = updates.get(photoInfo.loadId);
                if (newPhotos) {
                    const index = newPhotos.indexOf(selectedPhoto);
                    if (index > -1) {
                        newPhotos.splice(index, 1);
                    }
                }
            }
        });
    
        for (const [loadId, newPhotos] of updates.entries()) {
            const load = getLoadById(loadId);
            if (load) {
                updateLoad({ ...load, photos: newPhotos });
            }
        }
    
        setSelectedPhotos(new Set());
    };

    const handleDownload = () => {
        if (!customer) return;
        const headers = ['Pickup', 'Delivery', 'Date', 'Driver', 'Truck', 'Cost', 'Advance', 'Balance'];
        const data = filteredLoads.map(load => {
            const driver = getDriverById(load.driverId);
            const truck = getTruckById(load.truckId);
            const balance = load.totalAmount - load.customerAdvance;
            return [
                load.pickupLocation,
                load.deliveryLocation,
                new Date(load.pickupDateTime).toLocaleString(),
                driver?.name || 'N/A',
                truck?.number || 'N/A',
                formatCurrency(load.totalAmount),
                formatCurrency(load.customerAdvance),
                formatCurrency(balance)
            ];
        });
        const summary = [
            `Total Business: ${formatCurrency(totalBusiness)}`,
            `Total Amount Due: ${formatCurrency(totalOwed)}`
        ];
        downloadPdf(`Load History for Customer: ${customer.name}`, headers, data, `customer_${customer.name}_history`, summary);
    };

    const handleConfirmPayment = () => {
        const amount = parseFloat(paymentAmount);
        if (isNaN(amount) || amount <= 0) { alert("Please enter a valid payment amount."); return; }
        
        let remainingAmountToPay = amount;
        const pendingLoads = customerLoads
            .filter(l => (l.totalAmount - l.customerAdvance) > 0.01 && l.status !== LoadStatus.Cancelled)
            .sort((a, b) => new Date(a.pickupDateTime).getTime() - new Date(b.pickupDateTime).getTime());

        for (const load of pendingLoads) {
            if (remainingAmountToPay <= 0) break;
            const balance = load.totalAmount - load.customerAdvance;
            const paymentForThisLoad = Math.min(remainingAmountToPay, balance);
            const newPayment = { amount: paymentForThisLoad, date: new Date().toISOString(), method: paymentMethod };
            const updatedPayments = [...(load.customerPayments || []), newPayment];
            updateLoad({ ...load, customerAdvance: load.customerAdvance + paymentForThisLoad, customerPayments: updatedPayments });
            remainingAmountToPay -= paymentForThisLoad;
        }

        const pendingSales = customerSales
            .filter(s => (s.totalSaleAmount - s.amountPaid) > 0.01)
            .sort((a,b) => new Date(a.date).getTime() - new Date(b.date).getTime());
        
        for (const sale of pendingSales) {
            if (remainingAmountToPay <= 0) break;
            const balance = sale.totalSaleAmount - sale.amountPaid;
            const paymentForThisSale = Math.min(remainingAmountToPay, balance);
            const newPayment: CustomerPayment = { amount: paymentForThisSale, date: new Date().toISOString(), method: paymentMethod };
            updateMaterialSale({ ...sale, amountPaid: sale.amountPaid + paymentForThisSale, payments: [...(sale.payments || []), newPayment] });
            remainingAmountToPay -= paymentForThisSale;
        }

        setIsPaymentModalOpen(false);
        setPaymentAmount('');
        setPaymentMethod('Cash');
    };
    
    const handleSettleLoadPayment = (load: Load, paidAmount: number, method: string) => {
        const balance = load.totalAmount - load.customerAdvance;
        if (paidAmount > balance) { alert(`Payment cannot be more than the pending balance of ${formatCurrency(balance)}.`); return; }
        const newPayment: CustomerPayment = { amount: paidAmount, date: new Date().toISOString(), method };
        const updatedPayments = [...(load.customerPayments || []), newPayment];
        updateLoad({ ...load, customerAdvance: load.customerAdvance + paidAmount, customerPayments: updatedPayments });
        setEditingLoadForPayment(null);
    };

    const handleSettleSalePayment = (sale: MaterialSale, paidAmount: number, method: string) => {
        const balance = sale.totalSaleAmount - sale.amountPaid;
        if (paidAmount > balance) { alert(`Payment cannot be more than the pending balance of ${formatCurrency(balance)}.`); return; }
        const newPayment: CustomerPayment = { amount: paidAmount, date: new Date().toISOString(), method };
        updateMaterialSale({ ...sale, amountPaid: sale.amountPaid + paidAmount, payments: [...(sale.payments || []), newPayment] });
        setEditingSaleForPayment(null);
    };

    if (!customer) return <div>Customer not found.</div>;

    return (
        <div>
            <div className="bg-white p-6 rounded-xl shadow-md mb-6">
                <h2 className="text-2xl font-bold text-gray-800">{customer.name}</h2>
                <p className="text-gray-600">{customer.phone}</p>
            </div>
            
            <div className="grid grid-cols-2 gap-4 mb-6">
                <div className="bg-blue-50 border border-blue-200 p-4 rounded-lg text-center">
                    <p className="text-sm font-semibold text-blue-800 uppercase tracking-wider">Total Business</p>
                    <p className="text-2xl font-bold text-blue-600 mt-1">{formatCurrency(totalBusiness)}</p>
                </div>
                <div className="bg-green-50 border border-green-200 p-4 rounded-lg text-center">
                    <p className="text-sm font-semibold text-green-800 uppercase tracking-wider">Amount Due</p>
                    <p className="text-2xl font-bold text-green-600 mt-1">{formatCurrency(totalOwed)}</p>
                </div>
            </div>

            <div className="flex justify-between items-center mb-4">
                <h3 className="text-xl font-bold text-gray-800">Load History</h3>
                <div className="flex items-center space-x-2 flex-wrap gap-2">
                    <button onClick={() => setIsPaymentModalOpen(true)} className="bg-green-600 text-white font-bold py-2 px-4 rounded-lg shadow-sm hover:bg-green-700 flex items-center disabled:opacity-50 disabled:cursor-not-allowed" disabled={totalOwed <= 0.01}>
                        <ReceivePaymentIcon /> Payment
                    </button>
                     <button onClick={() => setIsPhotoGalleryOpen(true)} className="bg-gray-200 text-gray-700 font-bold py-2 px-4 rounded-lg shadow-sm hover:bg-gray-300 flex items-center disabled:opacity-50 disabled:cursor-not-allowed" disabled={allCustomerPhotosWithLoadId.length === 0}>
                        <PhotosIcon className="h-5 w-5 mr-2" /> Photos ({allCustomerPhotosWithLoadId.length})
                    </button>
                    <button onClick={handleDownload} className="bg-gray-200 text-gray-700 font-bold py-2 px-4 rounded-lg shadow-sm hover:bg-gray-300 flex items-center">
                        <DownloadIcon /> PDF
                    </button>
                </div>
            </div>
            <div className="p-4 bg-gray-50 rounded-lg mb-4 border space-y-4">
                <input type="text" placeholder="Search by location, driver, truck..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)} className={inputClasses} />
                 <div className="grid grid-cols-2 gap-4">
                    <div>
                        <label className={labelClasses}>From Date</label>
                        <input type="date" value={dateRange.start} onChange={e => setDateRange(prev => ({ ...prev, start: e.target.value }))} className={inputClasses} />
                    </div>
                    <div>
                        <label className={labelClasses}>To Date</label>
                        <input type="date" value={dateRange.end} onChange={e => setDateRange(prev => ({ ...prev, end: e.target.value }))} className={inputClasses} />
                    </div>
                </div>
            </div>
            <div className="space-y-4">
                {filteredLoads.length > 0 ? filteredLoads.map(load => {
                    const driver = getDriverById(load.driverId);
                    const truck = getTruckById(load.truckId);
                    const balance = load.totalAmount - load.customerAdvance;
                    return (
                        <div key={load.id} className="bg-white p-4 rounded-xl shadow-md cursor-pointer hover:shadow-lg transition-shadow relative" onClick={() => setViewingLoad(load)}>
                            {load.photos && load.photos.length > 0 && (
                                <div className="absolute top-3 right-3 text-gray-400">
                                    <PhotosIcon />
                                </div>
                            )}
                            <div className="flex justify-between items-start">
                                <div>
                                    <p className="font-bold text-gray-800">{load.pickupLocation} ➞ {load.deliveryLocation}</p>
                                    <p className="text-sm text-gray-500">{new Date(load.pickupDateTime).toLocaleString()}</p>
                                </div>
                                <span className={`px-3 py-1 text-xs font-semibold rounded-full ${
                                    load.status === LoadStatus.Active ? 'bg-blue-100 text-blue-800' : 
                                    load.status === LoadStatus.Completed ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
                                }`}>{load.status}</span>
                            </div>
                            <div className="mt-4 border-t pt-4 grid grid-cols-2 gap-4 text-sm">
                                <div><p className="font-semibold text-gray-500">Driver</p><p className="text-gray-800">{driver?.name || 'N/A'}</p></div>
                                <div><p className="font-semibold text-gray-500">Truck</p><p className="text-gray-800">{truck?.number || 'N/A'}</p></div>
                                <div><p className="font-semibold text-gray-500">Total Cost</p><p className="text-gray-800 font-semibold">{formatCurrency(load.totalAmount)}</p></div>
                                <div><p className="font-semibold text-gray-500">Advance Given</p><p className="text-gray-800">{formatCurrency(load.customerAdvance)}</p></div>
                                <div className={`col-span-2 p-3 rounded-lg ${balance > 0.01 ? 'bg-red-50 cursor-pointer hover:bg-red-100 transition-colors' : 'bg-green-50'}`} onClick={(e) => { e.stopPropagation(); if (balance > 0.01) setEditingLoadForPayment(load); }}>
                                    <p className="font-semibold text-gray-500">{balance > 0.01 ? 'Balance Pending' : 'Balance Cleared'}</p>
                                    <p className={`font-bold text-lg ${balance > 0.01 ? 'text-red-600' : 'text-green-600'}`}>{formatCurrency(balance)}</p>
                                    {balance <= 0.01 && load.customerPayments && load.customerPayments.length > 0 && (
                                        <div className="text-xs text-gray-600 mt-2 pt-2 border-t border-gray-200 space-y-1">
                                            {load.customerPayments.map((p, index) => (
                                                <div key={index} className="flex justify-between items-center">
                                                    <span>Paid on {new Date(p.date).toLocaleDateString()} via {p.method || 'N/A'}</span>
                                                    <span className="font-semibold text-gray-800">{formatCurrency(p.amount)}</span>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    )
                }) : (
                    <p className="text-center text-gray-500 py-8">No loads found for this customer.</p>
                )}
            </div>

            <div className="flex justify-between items-center mt-8 mb-4 pt-4 border-t">
                <h3 className="text-xl font-bold text-gray-800">Material Sales History</h3>
            </div>
            <div className="space-y-4">
                {customerSales.length > 0 ? customerSales.map(sale => {
                    const entry = getMaterialEntryById(sale.materialEntryId);
                    const balance = sale.totalSaleAmount - sale.amountPaid;
                    return (
                        <div key={sale.id} className="bg-white p-4 rounded-xl shadow-md">
                            <div className="flex justify-between items-start">
                                <div>
                                    <p className="font-bold text-lg text-gray-800">{entry?.materialName || 'Unknown Material'}</p>
                                    <p className="text-sm text-gray-500">{new Date(sale.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
                                </div>
                                <div className="text-right">
                                    <p className="font-bold text-lg text-blue-600">{formatCurrency(sale.totalSaleAmount)}</p>
                                    <p className="text-sm text-gray-500">{`${sale.unitsSold} units @ ${formatCurrency(sale.salePricePerUnit)}`}</p>
                                </div>
                            </div>
                            <div className={`mt-3 pt-3 border-t p-3 rounded-lg ${balance > 0.01 ? 'bg-red-50 cursor-pointer hover:bg-red-100 transition-colors' : 'bg-green-50'}`}
                                onClick={(e) => { e.stopPropagation(); if (balance > 0.01) setEditingSaleForPayment(sale); }}>
                                <p className="font-semibold text-gray-500">{balance > 0.01 ? 'Balance Pending' : 'Balance Cleared'}</p>
                                <p className={`font-bold text-lg ${balance > 0.01 ? 'text-red-600' : 'text-green-600'}`}>{formatCurrency(balance)}</p>
                                {balance <= 0.01 && sale.payments && sale.payments.length > 0 && (
                                    <div className="text-xs text-gray-600 mt-2 pt-2 border-t border-gray-200 space-y-1">
                                        {sale.payments.map((p, index) => (
                                            <div key={index} className="flex justify-between items-center">
                                                <span>Paid on {new Date(p.date).toLocaleDateString()} via {p.method || 'N/A'}</span>
                                                <span className="font-semibold text-gray-800">{formatCurrency(p.amount)}</span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    );
                }) : (
                    <p className="text-center text-gray-500 py-8">No material sales found for this customer.</p>
                )}
            </div>


            {editingSaleForPayment && <SettleSalePaymentModal sale={editingSaleForPayment} onSettle={handleSettleSalePayment} onClose={() => setEditingSaleForPayment(null)} />}
            {editingLoadForPayment && <SettleLoadPaymentModal load={editingLoadForPayment} onSettle={handleSettleLoadPayment} onClose={() => setEditingLoadForPayment(null)} />}
            {viewingLoad && <LoadDetailsModal load={viewingLoad} onClose={() => setViewingLoad(null)} />}
            {isPaymentModalOpen && (
                <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-50 p-4" onClick={() => setIsPaymentModalOpen(false)}>
                    <div className="bg-white rounded-lg shadow-xl p-6 w-11/12 max-w-sm" onClick={e => e.stopPropagation()}>
                        <h3 className="text-xl font-bold text-gray-800 mb-2">Receive Payment</h3>
                        <p className="text-gray-600 mb-4">Settle dues for <span className="font-semibold">{customer.name}</span>.</p>
                        <div className="bg-green-50 border-l-4 border-green-400 p-3 rounded-r-lg mb-4">
                            <p className="text-sm font-semibold text-green-800">Total Amount Due</p>
                            <p className="text-2xl font-bold text-green-600">{formatCurrency(totalOwed)}</p>
                        </div>
                        <div>
                            <label className={labelClasses} htmlFor="payment-amount">Amount Received (₹)</label>
                            <input id="payment-amount" type="number" value={paymentAmount} onChange={e => setPaymentAmount(e.target.value)} placeholder={`e.g., ${Math.round(totalOwed)}`} className={inputClasses} autoFocus />
                        </div>
                         <div className="mt-4">
                            <label className={labelClasses}>Payment Method</label>
                            <select value={paymentMethod} onChange={e => setPaymentMethod(e.target.value)} className={selectClasses}>
                                <option>Cash</option>
                                <option>Online</option>
                                <option>PhonePe</option>
                                <option>Google Pay</option>
                                <option>Bank Transfer</option>
                                <option>Other</option>
                            </select>
                        </div>
                        <div className="mt-6 flex flex-col space-y-2">
                             <button onClick={handleConfirmPayment} className="w-full bg-blue-600 text-white font-bold py-3 px-4 rounded-lg shadow-md hover:bg-blue-700">Confirm Payment</button>
                             <button onClick={() => setIsPaymentModalOpen(false)} className="w-full text-center text-gray-600 hover:bg-gray-100 font-semibold py-2 rounded-lg">Cancel</button>
                        </div>
                    </div>
                </div>
            )}
            
            {isPhotoGalleryOpen && (
                 <div className="fixed inset-0 bg-black bg-opacity-70 flex items-center justify-center z-50 p-4" onClick={() => setIsPhotoGalleryOpen(false)}>
                    <div className="bg-white rounded-lg shadow-xl w-full max-w-3xl h-full max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
                        <div className="p-4 border-b flex justify-between items-center">
                            <h3 className="text-xl font-bold">All Photos for {customer.name}</h3>
                             <button onClick={() => setIsPhotoGalleryOpen(false)} className="text-2xl text-gray-500 hover:text-gray-800">&times;</button>
                        </div>
                        <div className="p-2 bg-gray-50 border-b flex flex-wrap items-center gap-2">
                             <button onClick={handleSelectAllPhotos} className="bg-gray-200 text-gray-800 font-semibold py-2 px-3 rounded-lg text-sm">{selectedPhotos.size === allCustomerPhotosWithLoadId.length ? 'Deselect All' : 'Select All'}</button>
                             <button onClick={() => { /* Implement download */ }} className="bg-blue-600 text-white font-semibold py-2 px-3 rounded-lg text-sm disabled:opacity-50" disabled={selectedPhotos.size === 0}>Download Selected ({selectedPhotos.size})</button>
                             <button onClick={handleDeleteSelectedPhotos} className="bg-red-600 text-white font-semibold py-2 px-3 rounded-lg text-sm disabled:opacity-50" disabled={selectedPhotos.size === 0}>Delete Selected ({selectedPhotos.size})</button>
                        </div>
                        <div className="flex-grow overflow-y-auto p-4">
                             <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                                {allCustomerPhotosWithLoadId.map(({ photo }, index) => (
                                    <div key={index} className="relative cursor-pointer group" onClick={() => handlePhotoSelection(photo)}>
                                        <img src={photo} alt={`Customer photo ${index + 1}`} className="w-full h-32 object-cover rounded-lg shadow-sm" />
                                        <div className={`absolute inset-0 rounded-lg transition-all ${selectedPhotos.has(photo) ? 'ring-4 ring-blue-500' : ''}`}></div>
                                        {selectedPhotos.has(photo) && (
                                            <div className="absolute inset-0 bg-blue-500 bg-opacity-40 flex items-center justify-center rounded-lg">
                                                 <svg className="w-8 h-8 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7" /></svg>
                                            </div>
                                        )}
                                    </div>
                                ))}
                             </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

// --- MODAL SUB-COMPONENTS for CustomerDetailPage ---
const SettleLoadPaymentModal = ({ load, onClose, onSettle }: { load: Load, onClose: () => void, onSettle: (load: Load, amount: number, method: string) => void }) => {
    const [amount, setAmount] = useState('');
    const [method, setMethod] = useState('Cash');
    const balance = load.totalAmount - load.customerAdvance;
    const formatCurrency = (amount: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(amount);

    const handleSettle = () => {
        const paidAmount = parseFloat(amount);
        if (isNaN(paidAmount) || paidAmount <= 0) {
            alert("Please enter a valid amount.");
            return;
        }
        onSettle(load, paidAmount, method);
    };

    return (
        <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-50 p-4" onClick={onClose}>
            <div className="bg-white rounded-lg shadow-xl p-6 w-11/12 max-w-sm" onClick={e => e.stopPropagation()}>
                <h3 className="text-xl font-bold">Settle Load Balance</h3>
                <p className="text-sm text-gray-500 mt-1">{load.pickupLocation} ➞ {load.deliveryLocation}</p>
                <div className="bg-red-50 border-l-4 border-red-400 p-3 rounded-r-lg my-4">
                    <p className="text-sm font-semibold text-red-800">Balance Due</p>
                    <p className="text-2xl font-bold text-red-600">{formatCurrency(balance)}</p>
                </div>
                <div>
                    <label className={labelClasses}>Payment Amount (₹)</label>
                    <input type="number" value={amount} onChange={e => setAmount(e.target.value)} max={balance} placeholder={`e.g., ${Math.round(balance)}`} className={inputClasses} autoFocus />
                </div>
                 <div className="mt-4">
                    <label className={labelClasses}>Payment Method</label>
                    <select value={method} onChange={e => setMethod(e.target.value)} className={selectClasses}>
                        <option>Cash</option>
                        <option>PhonePe</option>
                        <option>Google Pay</option>
                        <option>Bank Transfer</option>
                        <option>Online</option>
                        <option>Other</option>
                    </select>
                </div>
                <div className="mt-6 flex flex-col space-y-2">
                    <button onClick={handleSettle} className="w-full bg-blue-600 text-white font-bold py-3 px-4 rounded-lg">Confirm Payment</button>
                    <button onClick={onClose} className="w-full text-center text-gray-600 hover:bg-gray-100 font-semibold py-2 rounded-lg">Cancel</button>
                </div>
            </div>
        </div>
    );
};

const SettleSalePaymentModal = ({ sale, onClose, onSettle }: { sale: MaterialSale, onClose: () => void, onSettle: (sale: MaterialSale, amount: number, method: string) => void }) => {
    const [amount, setAmount] = useState('');
    const [method, setMethod] = useState('Cash');
    const balance = sale.totalSaleAmount - sale.amountPaid;
    const formatCurrency = (amount: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(amount);

    const handleSettle = () => {
        const paidAmount = parseFloat(amount);
        if (isNaN(paidAmount) || paidAmount <= 0) { alert("Please enter a valid amount."); return; }
        if (paidAmount > balance) { alert(`Payment cannot be more than the pending balance of ${formatCurrency(balance)}.`); return; }
        onSettle(sale, paidAmount, method);
    };

    return (
        <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-50 p-4" onClick={onClose}>
            <div className="bg-white rounded-lg shadow-xl p-6 w-11/12 max-w-sm" onClick={e => e.stopPropagation()}>
                <h3 className="text-xl font-bold">Settle Sale Balance</h3>
                <div className="bg-red-50 border-l-4 border-red-400 p-3 rounded-r-lg my-4">
                    <p className="text-sm font-semibold text-red-800">Balance Due</p>
                    <p className="text-2xl font-bold text-red-600">{formatCurrency(balance)}</p>
                </div>
                <div>
                    <label className={labelClasses}>Payment Amount (₹)</label>
                    <input type="number" value={amount} onChange={e => setAmount(e.target.value)} max={balance} placeholder={`e.g., ${Math.round(balance)}`} className={inputClasses} autoFocus />
                </div>
                <div className="mt-4">
                    <label className={labelClasses}>Payment Method</label>
                    <select value={method} onChange={e => setMethod(e.target.value)} className={selectClasses}>
                        <option>Cash</option>
                        <option>PhonePe</option>
                        <option>Google Pay</option>
                        <option>Bank Transfer</option>
                        <option>Online</option>
                        <option>Other</option>
                    </select>
                </div>
                <div className="mt-6 flex flex-col space-y-2">
                    <button onClick={handleSettle} className="w-full bg-blue-600 text-white font-bold py-3 px-4 rounded-lg">Confirm Payment</button>
                    <button onClick={onClose} className="w-full text-center text-gray-600 hover:bg-gray-100 font-semibold py-2 rounded-lg">Cancel</button>
                </div>
            </div>
        </div>
    );
};

const LoadDetailsModal = ({ load, onClose }: { load: Load, onClose: () => void }) => {
    const downloadImage = (base64Image: string, fileName: string) => {
        const link = document.createElement('a');
        link.href = base64Image;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };
    return (
        <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-40 p-4" onClick={onClose}>
            <div className="bg-white rounded-lg shadow-xl p-6 w-11/12 max-w-md max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
                <div className="flex justify-between items-center border-b pb-3 mb-4">
                     <h3 className="text-xl font-bold">Load Details</h3>
                     <button onClick={onClose} className="text-2xl text-gray-500 hover:text-gray-800">&times;</button>
                </div>
                <p className="text-sm text-gray-500 mb-4 font-semibold">{load.pickupLocation} ➞ {load.deliveryLocation}</p>
                {load.notes && (<div><h4 className="font-semibold text-gray-700">Notes:</h4><p className="bg-gray-100 p-3 rounded-md text-gray-600 my-2 whitespace-pre-wrap">{load.notes}</p></div>)}
                {load.photos && load.photos.length > 0 && (
                    <div className="mt-4"><h4 className="font-semibold text-gray-700">Photos:</h4>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-2">
                            {load.photos.map((p, i) => 
                                <div key={i} className="relative group">
                                    <img src={p} className="w-full h-24 object-cover rounded-md" alt={`Load photo ${i+1}`} />
                                    <div className="absolute inset-0 bg-black bg-opacity-0 group-hover:bg-opacity-40 transition-all duration-300 flex items-center justify-center">
                                        <button onClick={(e) => { e.stopPropagation(); downloadImage(p, `load_${load.id}_photo_${i+1}.jpg`); }} className="bg-white text-gray-800 p-2 rounded-full shadow-lg opacity-0 group-hover:opacity-100 transition-opacity duration-300" title="Download Photo">
                                            <DownloadIcon className="h-5 w-5" />
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                )}
                {(!load.notes && (!load.photos || load.photos.length === 0)) && (<p className="text-center text-gray-500 py-4">No notes or photos for this load.</p>)}
                <button onClick={onClose} className="w-full mt-6 bg-blue-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-blue-700">Close</button>
            </div>
        </div>
    );
};

const LoadsPage = ({ navigateTo }: { navigateTo: (page: Page) => void }) => {
    const { loads, getCustomerById, getTruckById, updateLoad, customers, drivers, trucks } = useAppContext();
    const [filter, setFilter] = useState<LoadStatus | 'All'>('All');
    const [selectedLoad, setSelectedLoad] = useState<Load | null>(null);
    const [showAdvanced, setShowAdvanced] = useState(false);
    const [dateRange, setDateRange] = useState({ start: '', end: '' });
    const [selectedCustomer, setSelectedCustomer] = useState('All');
    const [selectedDriver, setSelectedDriver] = useState('All');
    const [selectedTruck, setSelectedTruck] = useState('All');

    const handleOpenModal = (load: Load) => setSelectedLoad(load);
    const handleCloseModal = () => setSelectedLoad(null);

    const handleStatusChange = (status: LoadStatus) => {
        if (selectedLoad) {
            updateLoad({ ...selectedLoad, status });
            handleCloseModal();
        }
    };

    const handleEdit = () => {
        if (selectedLoad) {
            navigateTo({ name: 'add-load', loadId: selectedLoad.id });
            handleCloseModal();
        }
    };
    
    const filteredLoads = useMemo(() => {
        return loads.filter(load => {
            if (filter !== 'All' && load.status !== filter) return false;
            if (dateRange.start) {
                const loadDate = new Date(load.pickupDateTime);
                const startDate = new Date(dateRange.start);
                if (loadDate.setHours(0,0,0,0) < startDate.setHours(0,0,0,0)) return false;
            }
            if (dateRange.end) {
                const loadDate = new Date(load.pickupDateTime);
                const endDate = new Date(dateRange.end);
                if (loadDate.setHours(0,0,0,0) > endDate.setHours(0,0,0,0)) return false;
            }
            if (selectedCustomer !== 'All' && load.customerId !== selectedCustomer) return false;
            if (selectedDriver !== 'All' && load.driverId !== selectedDriver) return false;
            if (selectedTruck !== 'All' && load.truckId !== selectedTruck) return false;
            return true;
        }).sort((a,b) => new Date(b.pickupDateTime).getTime() - new Date(a.pickupDateTime).getTime());
    }, [loads, filter, dateRange, selectedCustomer, selectedDriver, selectedTruck]);


    const handleDownload = () => {
        const headers = ['Pickup', 'Delivery', 'Date', 'Customer', 'Truck', 'Status'];
        const data = filteredLoads.map(load => {
            const customer = getCustomerById(load.customerId);
            const truck = getTruckById(load.truckId);
            return [
                load.pickupLocation,
                load.deliveryLocation,
                new Date(load.pickupDateTime).toLocaleString(),
                customer?.name || 'N/A',
                truck?.number || 'N/A',
                load.status
            ];
        });
        const title = filter === 'All' ? 'All Loads' : `${filter} Loads`;
        downloadPdf(title, headers, data, 'loads_report');
    };

    const handleClearFilters = () => {
        setFilter('All');
        setDateRange({ start: '', end: '' });
        setSelectedCustomer('All');
        setSelectedDriver('All');
        setSelectedTruck('All');
    };

    return (
        <div>
            <div className="flex justify-between items-center mb-4">
                <h2 className="text-lg font-semibold">{filteredLoads.length} of {loads.length} loads</h2>
                <div className="flex space-x-2">
                    <button onClick={handleDownload} className="bg-gray-200 text-gray-700 font-bold py-2 px-4 rounded-lg shadow-sm hover:bg-gray-300 flex items-center">
                        <DownloadIcon /> PDF
                    </button>
                    <button onClick={() => navigateTo({ name: 'add-load' })} className="bg-blue-600 text-white font-bold py-2 px-4 rounded-lg shadow-md hover:bg-blue-700">+ Add Load</button>
                </div>
            </div>
            <div className="flex space-x-2 mb-4 overflow-x-auto pb-2">
                {(['All', ...Object.values(LoadStatus)] as const).map(f => (
                    <button key={f} onClick={() => setFilter(f)} className={`px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap ${filter === f ? 'bg-blue-600 text-white' : 'bg-white text-gray-700 border'}`}>{f}</button>
                ))}
                <button onClick={() => setShowAdvanced(!showAdvanced)} className={`px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap flex items-center space-x-2 transition-colors ${showAdvanced ? 'bg-blue-100 text-blue-800 border border-blue-300' : 'bg-white text-gray-700 border'}`}>
                     <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z" /></svg>
                    <span>More Filters</span>
                </button>
            </div>

            {showAdvanced && (
                <div className="p-4 bg-gray-50 rounded-lg mb-4 border space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div><label className={labelClasses}>From Date</label><input type="date" value={dateRange.start} onChange={e => setDateRange(prev => ({ ...prev, start: e.target.value }))} className={inputClasses} /></div>
                        <div><label className={labelClasses}>To Date</label><input type="date" value={dateRange.end} onChange={e => setDateRange(prev => ({ ...prev, end: e.target.value }))} className={inputClasses} /></div>
                        <div><label className={labelClasses}>Customer</label><select value={selectedCustomer} onChange={e => setSelectedCustomer(e.target.value)} className={selectClasses}><option value="All">All Customers</option>{customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
                        <div><label className={labelClasses}>Driver</label><select value={selectedDriver} onChange={e => setSelectedDriver(e.target.value)} className={selectClasses}><option value="All">All Drivers</option>{drivers.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
                        <div className="md:col-span-2"><label className={labelClasses}>Truck</label><select value={selectedTruck} onChange={e => setSelectedTruck(e.target.value)} className={selectClasses}><option value="All">All Trucks</option>{trucks.map(t => <option key={t.id} value={t.id}>{t.number}</option>)}</select></div>
                    </div>
                    <div className="flex justify-end"><button onClick={handleClearFilters} className="text-sm font-semibold text-gray-600 hover:text-blue-600 p-2">Clear All Filters</button></div>
                </div>
            )}

            <div className="space-y-4">
                {filteredLoads.length > 0 ? filteredLoads.map(load => {
                    const customer = getCustomerById(load.customerId);
                    const truck = getTruckById(load.truckId);
                    return (
                        <div key={load.id} onClick={() => handleOpenModal(load)} className="bg-white p-4 rounded-xl shadow-md cursor-pointer hover:bg-gray-50 transition-all duration-200">
                            <div className="flex justify-between items-start">
                                <div>
                                    <p className="font-bold text-gray-800">{load.pickupLocation} ➞ {load.deliveryLocation}</p>
                                    <p className="text-sm text-gray-500">{customer?.name || 'N/A'} • {truck?.number || 'N/A'}</p>
                                    <p className="text-xs text-gray-400">{new Date(load.pickupDateTime).toLocaleString()}</p>
                                </div>
                                <span className={`px-3 py-1 text-xs font-semibold rounded-full ${
                                    load.status === LoadStatus.Active ? 'bg-blue-100 text-blue-800' : 
                                    load.status === LoadStatus.Completed ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
                                }`}>{load.status}</span>
                            </div>
                        </div>
                    )
                }) : (
                    <div className="text-center py-16 bg-white rounded-xl shadow-md">
                        <LoadsIcon active={false} />
                        <h3 className="mt-2 text-xl font-semibold text-gray-800">No loads found</h3>
                        <p className="mt-1 text-gray-500">Try adjusting your filters or add a new load.</p>
                        <button onClick={() => navigateTo({ name: 'add-load' })} className="mt-4 bg-blue-600 text-white font-bold py-2 px-6 rounded-lg shadow-md hover:bg-blue-700">+ Add Load</button>
                    </div>
                )}
            </div>

            {selectedLoad && (
                <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-30" onClick={handleCloseModal}>
                    <div className="bg-white rounded-2xl shadow-lg p-6 w-11/12 max-w-sm" onClick={e => e.stopPropagation()}>
                        <h3 className="text-xl font-bold text-gray-800 text-center">Load Actions</h3>
                        <p className="text-center text-gray-500 mb-6 border-b pb-4">{selectedLoad.pickupLocation} <span className="font-semibold">➞</span> {selectedLoad.deliveryLocation}</p>
                        
                        <div className="space-y-3">
                            <p className="text-sm font-semibold text-gray-600 mb-1">Change Status:</p>
                            <div className="grid grid-cols-1 gap-2">
                                {Object.values(LoadStatus).map(status => (
                                    <button
                                        key={status}
                                        onClick={() => handleStatusChange(status)}
                                        className={`w-full p-3 rounded-lg font-bold text-sm transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 ${ selectedLoad.status === status ? 'bg-blue-600 text-white shadow-md' : 'bg-white text-blue-600 border-2 border-blue-500 hover:bg-blue-50' }`}>
                                        Mark as {status}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="mt-6 border-t pt-6 space-y-3">
                            <button onClick={handleEdit} className="w-full p-3 bg-blue-600 text-white rounded-lg font-bold shadow-md hover:bg-blue-700 transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500">View / Edit Details</button>
                            <button onClick={handleCloseModal} className="w-full p-3 text-center text-gray-600 hover:bg-gray-100 font-semibold rounded-lg transition-colors">Cancel</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

const MaterialsPage = ({ navigateTo }: { navigateTo: (page: Page) => void }) => {
    const { materials, getSalesForMaterialEntry, materialSales, getMaterialEntryById, getCustomerById, updateMaterialSale } = useAppContext();
    const [activeTab, setActiveTab] = useState<'imports' | 'sales'>('imports');
    const [searchTerm, setSearchTerm] = useState('');
    const [dateRange, setDateRange] = useState({ start: '', end: '' });
    const [editingSale, setEditingSale] = useState<MaterialSale | null>(null);
    const formatCurrency = (amount: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(amount);

    const handleClearFilters = () => {
        setSearchTerm('');
        setDateRange({ start: '', end: '' });
    };

    const { total20mm, total40mm } = useMemo(() => {
        return materials.reduce((acc, m) => {
            if (m.materialName === '20mm' || m.materialName === '20mm Special') {
                acc.total20mm += m.units;
            } else if (m.materialName === '40mm' || m.materialName === '40mm Special') {
                acc.total40mm += m.units;
            }
            return acc;
        }, { total20mm: 0, total40mm: 0 });
    }, [materials]);

    const specialTotalUnits = total20mm + total40mm;
    
    // --- Data for Imports Tab ---
    const filteredImports = useMemo(() => materials.filter(m => {
        const textMatch = m.materialName.toLowerCase().includes(searchTerm.toLowerCase()) || (m.supplier && m.supplier.toLowerCase().includes(searchTerm.toLowerCase()));
        if (!textMatch) return false;
        if (dateRange.start) { const itemDate = new Date(m.date); const startDate = new Date(dateRange.start); if (itemDate.setHours(0,0,0,0) < startDate.setHours(0,0,0,0)) return false; }
        if (dateRange.end) { const itemDate = new Date(m.date); const endDate = new Date(dateRange.end); if (itemDate.setHours(0,0,0,0) > endDate.setHours(0,0,0,0)) return false; }
        return true;
    }), [materials, searchTerm, dateRange]);
    const totalInvestment = useMemo(() => materials.reduce((acc, m) => acc + m.totalCost, 0), [materials]);

    // --- Data for Sales Tab ---
    const filteredSales = useMemo(() => materialSales.filter(s => {
        const entry = getMaterialEntryById(s.materialEntryId);
        const customer = getCustomerById(s.customerId);
        const search = searchTerm.toLowerCase();
        const textMatch = (entry && entry.materialName.toLowerCase().includes(search)) || (customer && customer.name.toLowerCase().includes(search));
        if (!textMatch) return false;
        if (dateRange.start) { const itemDate = new Date(s.date); const startDate = new Date(dateRange.start); if (itemDate.setHours(0,0,0,0) < startDate.setHours(0,0,0,0)) return false; }
        if (dateRange.end) { const itemDate = new Date(s.date); const endDate = new Date(dateRange.end); if (itemDate.setHours(0,0,0,0) > endDate.setHours(0,0,0,0)) return false; }
        return true;
    }), [materialSales, searchTerm, dateRange, getMaterialEntryById, getCustomerById]);

    const totalRevenue = useMemo(() => materialSales.reduce((acc, s) => acc + s.totalSaleAmount, 0), [materialSales]);
    const totalBalanceDue = useMemo(() => materialSales.reduce((acc, s) => acc + (s.totalSaleAmount - s.amountPaid), 0), [materialSales]);
    
    const handleSettleSalePayment = (sale: MaterialSale, amount: number, method: string) => {
        const newAmountPaid = sale.amountPaid + amount;
        const newPayment: CustomerPayment = { amount, date: new Date().toISOString(), method };
        updateMaterialSale({ ...sale, amountPaid: newAmountPaid, payments: [...(sale.payments || []), newPayment] });
        setEditingSale(null);
    };

    const handleDownload = () => {
        if (activeTab === 'imports') {
            const headers = ['Date', 'Material', 'Units', 'Unit Cost', 'Total Cost', 'Supplier'];
            const data = filteredImports.map(m => [ new Date(m.date).toLocaleDateString(), m.materialName, m.units, formatCurrency(m.unitCost), formatCurrency(m.totalCost), m.supplier || 'N/A' ]);
            downloadPdf('Materials Import Report', headers, data, 'materials_imports_report');
        } else {
            const headers = ['Date', 'Material', 'Customer', 'Units Sold', 'Sale Price', 'Total', 'Paid', 'Balance'];
            const data = filteredSales.map(s => {
                const entry = getMaterialEntryById(s.materialEntryId);
                const customer = getCustomerById(s.customerId);
                return [ new Date(s.date).toLocaleDateString(), entry?.materialName || 'N/A', customer?.name || 'N/A', s.unitsSold, formatCurrency(s.salePricePerUnit), formatCurrency(s.totalSaleAmount), formatCurrency(s.amountPaid), formatCurrency(s.totalSaleAmount - s.amountPaid) ];
            });
            downloadPdf('Material Sales Report', headers, data, 'material_sales_report');
        }
    };
    
    return (
        <div>
            {activeTab === 'imports' ? (
                <div>
                    <div className="grid grid-cols-2 gap-4 mb-2">
                        <StatCard title="Total Units Imported" value={specialTotalUnits.toLocaleString()} icon={<MaterialsIcon active={false} />} />
                        <StatCard title="Total Investment" value={formatCurrency(totalInvestment)} icon={<span className="text-blue-500 font-bold text-2xl">₹</span>} />
                    </div>
                    <div className="bg-white p-3 rounded-lg shadow-md mb-6 text-center text-sm text-gray-600">
                        <span className="font-semibold">Breakdown:</span> 20mm: <span className="font-bold text-gray-800">{total20mm.toLocaleString()}</span> units • 40mm: <span className="font-bold text-gray-800">{total40mm.toLocaleString()}</span> units
                    </div>
                </div>
            ) : (
                <div className="grid grid-cols-2 gap-4 mb-6">
                    <StatCard title="Total Revenue" value={formatCurrency(totalRevenue)} icon={<span className="text-green-500 font-bold text-2xl">₹</span>} />
                    <StatCard title="Balance Due" value={formatCurrency(totalBalanceDue)} icon={<span className="text-red-500 font-bold text-2xl">₹</span>} />
                </div>
            )}

            <div className="flex justify-between items-center mb-4">
                <h2 className="text-lg font-semibold">{activeTab === 'imports' ? `${filteredImports.length} of ${materials.length} entries` : `${filteredSales.length} of ${materialSales.length} sales`}</h2>
                <div className="flex space-x-2"><button onClick={handleDownload} className="bg-gray-200 text-gray-700 font-bold py-2 px-4 rounded-lg shadow-sm hover:bg-gray-300 flex items-center"><DownloadIcon /> PDF</button><button onClick={() => navigateTo({ name: activeTab === 'imports' ? 'add-material' : 'select-material-for-sale' })} className="bg-blue-600 text-white font-bold py-2 px-4 rounded-lg shadow-md hover:bg-blue-700">{activeTab === 'imports' ? '+ Add Import' : '+ Add Sale'}</button></div>
            </div>
            
            <div className="grid grid-cols-2 gap-2 p-1 bg-gray-200 rounded-lg mb-4"><button onClick={() => { setActiveTab('imports'); handleClearFilters(); }} className={`w-full text-center font-semibold py-2 rounded-md transition-colors ${activeTab === 'imports' ? 'bg-white text-blue-600 shadow' : 'bg-transparent text-gray-600'}`}>Imports</button><button onClick={() => { setActiveTab('sales'); handleClearFilters(); }} className={`w-full text-center font-semibold py-2 rounded-md transition-colors ${activeTab === 'sales' ? 'bg-white text-blue-600 shadow' : 'bg-transparent text-gray-600'}`}>Sales</button></div>
            
            <div className="p-4 bg-gray-50 rounded-lg mb-4 border space-y-4">
                <input type="text" placeholder={activeTab === 'imports' ? "Search by material or supplier..." : "Search by material or customer..."} value={searchTerm} onChange={e => setSearchTerm(e.target.value)} className={inputClasses} />
                 <div className="grid grid-cols-2 gap-4">
                    <div><label className={labelClasses}>From Date</label><input type="date" value={dateRange.start} onChange={e => setDateRange(prev => ({ ...prev, start: e.target.value }))} className={inputClasses} /></div>
                    <div><label className={labelClasses}>To Date</label><input type="date" value={dateRange.end} onChange={e => setDateRange(prev => ({ ...prev, end: e.target.value }))} className={inputClasses} /></div>
                </div>
                <div className="flex justify-end"><button onClick={handleClearFilters} className="text-sm font-semibold text-gray-600 hover:text-blue-600 p-2">Clear Filters</button></div>
            </div>
            
            {activeTab === 'imports' ? (
                <div className="space-y-3">
                    {filteredImports.length > 0 ? filteredImports.map(entry => {
                        const sales = getSalesForMaterialEntry(entry.id);
                        const unitsSold = sales.reduce((acc, s) => acc + s.unitsSold, 0);
                        const remainingUnits = entry.units - unitsSold;
                        return (
                            <div key={entry.id} className="bg-white p-4 rounded-xl shadow-md cursor-pointer hover:shadow-lg transition-shadow" onClick={() => navigateTo({name: 'material-entry-detail', materialEntryId: entry.id})}>
                                <div className="flex justify-between items-start">
                                    <div>
                                        <p className="font-bold text-lg text-gray-800">{entry.materialName}</p>
                                        <p className="text-sm text-gray-500">{new Date(entry.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
                                        {entry.supplier && <p className="text-xs text-gray-400">Supplier: {entry.supplier}</p>}
                                    </div>
                                    <div className="text-right"><p className="font-bold text-lg text-blue-600">{formatCurrency(entry.totalCost)}</p><p className="text-sm text-gray-500">{`${entry.units.toLocaleString()} units @ ${formatCurrency(entry.unitCost)}`}</p></div>
                                </div>
                                <div className="mt-3 pt-3 border-t"><p className="text-sm text-gray-500">In Stock: <span className={`font-bold ${remainingUnits > 0 ? 'text-green-600' : 'text-red-600'}`}>{remainingUnits.toLocaleString()}</span> / {entry.units.toLocaleString()} units</p></div>
                            </div>
                        )
                    }) : (<div className="text-center py-16 bg-white rounded-xl shadow-md"><MaterialsIcon active={false} /><h3 className="mt-2 text-xl font-semibold text-gray-800">No material imports found</h3><p className="mt-1 text-gray-500">Get started by adding a new material import.</p><button onClick={() => navigateTo({ name: 'add-material' })} className="mt-4 bg-blue-600 text-white font-bold py-2 px-6 rounded-lg shadow-md hover:bg-blue-700">+ Add Import</button></div>)}
                </div>
            ) : (
                <div className="space-y-3">
                    {filteredSales.length > 0 ? filteredSales.map(sale => {
                        const entry = getMaterialEntryById(sale.materialEntryId);
                        const customer = getCustomerById(sale.customerId);
                        const balance = sale.totalSaleAmount - sale.amountPaid;
                        return (
                            <div key={sale.id} className="bg-white p-4 rounded-xl shadow-md">
                                <div className="flex justify-between items-start">
                                    <div>
                                        <p className="font-bold text-lg text-gray-800">{entry?.materialName || 'Unknown Material'}</p>
                                        <p className="text-sm text-gray-500">Sold to: {customer?.name || 'N/A'}</p>
                                        <p className="text-xs text-gray-400">{new Date(sale.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
                                    </div>
                                    <div className="text-right"><p className="font-bold text-lg text-blue-600">{formatCurrency(sale.totalSaleAmount)}</p><p className="text-sm text-gray-500">{`${sale.unitsSold} units @ ${formatCurrency(sale.salePricePerUnit)}`}</p></div>
                                </div>
                                <div className={`mt-3 pt-3 border-t p-2 rounded-md ${balance > 0.01 ? 'bg-red-50 cursor-pointer hover:bg-red-100 transition-colors' : 'bg-green-50'}`} onClick={() => { if(balance > 0.01) setEditingSale(sale)}}>
                                    <p className="font-semibold text-sm text-gray-500">Balance Pending</p>
                                    <p className={`font-bold text-lg ${balance > 0.01 ? 'text-red-600' : 'text-green-600'}`}>{formatCurrency(balance)}</p>
                                </div>
                            </div>
                        )
                    }) : (<div className="text-center py-16 bg-white rounded-xl shadow-md"><MaterialsIcon active={false} /><h3 className="mt-2 text-xl font-semibold text-gray-800">No sales recorded</h3><p className="mt-1 text-gray-500">Record your first material sale to a customer.</p><button onClick={() => navigateTo({ name: 'select-material-for-sale' })} className="mt-4 bg-blue-600 text-white font-bold py-2 px-6 rounded-lg shadow-md hover:bg-blue-700">+ Add Sale</button></div>)}
                </div>
            )}
            {editingSale && <SettleSalePaymentModal sale={editingSale} onSettle={handleSettleSalePayment} onClose={() => setEditingSale(null)} />}
        </div>
    );
};

const AddMaterialPage = ({ navigateTo }: { navigateTo: (page: Page) => void }) => {
    const { addMaterialEntry } = useAppContext();
    const [materialName, setMaterialName] = useState(MATERIAL_OPTIONS[0]);
    const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
    const [units, setUnits] = useState('');
    const [unitCost, setUnitCost] = useState('');
    const [supplier, setSupplier] = useState('');
    const [notes, setNotes] = useState('');

    const totalCost = useMemo(() => {
        const u = parseFloat(units);
        const c = parseFloat(unitCost);
        return !isNaN(u) && !isNaN(c) ? u * c : 0;
    }, [units, unitCost]);

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!materialName || !date || !units || !unitCost) { alert('Please fill all required fields.'); return; }
        addMaterialEntry({ materialName, date, units: parseFloat(units), unitCost: parseFloat(unitCost), supplier: supplier || undefined, notes: notes || undefined });
        navigateTo({ name: 'materials' });
    };

    return (
        <form onSubmit={handleSubmit} className="bg-white p-6 rounded-xl shadow-md space-y-6">
            <h3 className="text-lg font-bold border-b pb-2">Material Entry Details</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div><label className={labelClasses} htmlFor="material-name">Material Name</label><select id="material-name" value={materialName} onChange={e => setMaterialName(e.target.value)} className={selectClasses} required>{MATERIAL_OPTIONS.map(option => <option key={option} value={option}>{option}</option>)}</select></div>
                <div><label className={labelClasses} htmlFor="date">Date</label><input id="date" type="date" value={date} onChange={e => setDate(e.target.value)} className={inputClasses} required /></div>
                <div><label className={labelClasses} htmlFor="units">Units (e.g., tons, quantity)</label><input id="units" type="number" step="0.01" value={units} onChange={e => setUnits(e.target.value)} placeholder="e.g., 100" className={inputClasses} required /></div>
                <div><label className={labelClasses} htmlFor="unit-cost">Cost per Unit (₹)</label><input id="unit-cost" type="number" step="0.01" value={unitCost} onChange={e => setUnitCost(e.target.value)} placeholder="e.g., 1500" className={inputClasses} required /></div>
                <div className="md:col-span-2"><div className="bg-blue-50 p-3 rounded-lg text-center"><p className="text-sm font-semibold text-blue-800">Total Cost</p><p className="text-2xl font-bold text-blue-600">{new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(totalCost)}</p></div></div>
                <div><label className={labelClasses} htmlFor="supplier">Supplier (Optional)</label><input id="supplier" type="text" value={supplier} onChange={e => setSupplier(e.target.value)} placeholder="Enter supplier name" className={inputClasses} /></div>
                <div className="md:col-span-2"><label className={labelClasses} htmlFor="notes">Notes (Optional)</label><textarea id="notes" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Add any notes..." className={inputClasses + " h-24"} /></div>
            </div>
            <button type="submit" className="w-full bg-blue-600 text-white font-bold py-3 px-4 rounded-lg shadow-md hover:bg-blue-700">Save Entry</button>
        </form>
    );
};

const MaterialEntryDetailPage = ({ materialEntryId, navigateTo }: { materialEntryId: string, navigateTo: (page: Page) => void }) => {
    const { getMaterialEntryById, getSalesForMaterialEntry, getCustomerById, updateMaterialSale } = useAppContext();
    const entry = getMaterialEntryById(materialEntryId);
    const formatCurrency = (amount: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(amount);

    const sales = useMemo(() => getSalesForMaterialEntry(materialEntryId), [getSalesForMaterialEntry, materialEntryId]);
    const unitsSold = useMemo(() => sales.reduce((acc, s) => acc + s.unitsSold, 0), [sales]);
    const remainingUnits = entry ? entry.units - unitsSold : 0;
    const totalRevenue = useMemo(() => sales.reduce((acc, s) => acc + s.totalSaleAmount, 0), [sales]);

    const [editingSale, setEditingSale] = useState<MaterialSale | null>(null);

    const handleSettleSalePayment = (sale: MaterialSale, amount: number, method: string) => {
        const newAmountPaid = sale.amountPaid + amount;
        const newPayment: CustomerPayment = { amount, date: new Date().toISOString(), method };
        updateMaterialSale({ ...sale, amountPaid: newAmountPaid, payments: [...(sale.payments || []), newPayment] });
        setEditingSale(null);
    };

    if (!entry) return <div>Material entry not found.</div>;

    return (
        <div>
            <div className="bg-white p-6 rounded-xl shadow-md mb-6">
                <h2 className="text-2xl font-bold text-gray-800">{entry.materialName}</h2>
                <p className="text-gray-600">Imported on {new Date(entry.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
                {entry.supplier && <p className="text-sm text-gray-500">From: {entry.supplier}</p>}
                <div className="mt-4 border-t pt-4 grid grid-cols-2 gap-4 text-sm">
                    <div><p className="font-semibold text-gray-500">Initial Units</p><p className="text-gray-800 font-semibold">{entry.units.toLocaleString()}</p></div>
                    <div><p className="font-semibold text-gray-500">Total Investment</p><p className="text-gray-800 font-semibold">{formatCurrency(entry.totalCost)}</p></div>
                </div>
            </div>

            <div className="grid grid-cols-2 gap-4 mb-6">
                 <div className="bg-green-50 border border-green-200 p-4 rounded-lg text-center"><p className="text-sm font-semibold text-green-800 uppercase tracking-wider">Units In Stock</p><p className="text-3xl font-bold text-green-600 mt-1">{remainingUnits.toLocaleString()}</p></div>
                <div className="bg-blue-50 border border-blue-200 p-4 rounded-lg text-center"><p className="text-sm font-semibold text-blue-800 uppercase tracking-wider">Total Revenue</p><p className="text-3xl font-bold text-blue-600 mt-1">{formatCurrency(totalRevenue)}</p></div>
            </div>

            <div className="flex justify-between items-center mb-4"><h3 className="text-xl font-bold text-gray-800">Sales History ({sales.length})</h3><button onClick={() => navigateTo({ name: 'add-material-sale', materialEntryId })} className="bg-blue-600 text-white font-bold py-2 px-4 rounded-lg shadow-md hover:bg-blue-700 disabled:opacity-50" disabled={remainingUnits <= 0}>+ Add Sale</button></div>

            <div className="space-y-4">
                {sales.length > 0 ? sales.map(sale => {
                    const customer = getCustomerById(sale.customerId);
                    const balance = sale.totalSaleAmount - sale.amountPaid;
                    return (
                        <div key={sale.id} className="bg-white p-4 rounded-xl shadow-md">
                            <div className="flex justify-between items-start">
                                <div><p className="font-bold text-gray-800">Sold to: {customer?.name || 'N/A'}</p><p className="text-sm text-gray-500">{new Date(sale.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</p></div>
                                 <p className="font-bold text-lg text-blue-600">{formatCurrency(sale.totalSaleAmount)}</p>
                            </div>
                             <p className="text-sm text-gray-500 mt-1">{`${sale.unitsSold.toLocaleString()} units @ ${formatCurrency(sale.salePricePerUnit)}`}</p>
                            <div className="mt-4 border-t pt-4 grid grid-cols-2 gap-4 text-sm">
                                <div><p className="font-semibold text-gray-500">Amount Paid</p><p className="text-gray-800">{formatCurrency(sale.amountPaid)}</p></div>
                                <div className={`p-2 rounded-md ${balance > 0.01 ? 'bg-red-50 cursor-pointer hover:bg-red-100 transition-colors' : 'bg-green-50'}`}
                                    onClick={() => { if (balance > 0.01) setEditingSale(sale); }}>
                                    <p className="font-semibold text-gray-500">Balance Pending</p>
                                    <p className={`font-bold ${balance > 0.01 ? 'text-red-600' : 'text-green-600'}`}>{formatCurrency(balance)}</p>
                                    {balance > 0.01 && <p className="text-xs text-red-500 mt-1">Click to Settle</p>}
                                </div>
                            </div>
                        </div>
                    );
                }) : (<div className="text-center py-16 bg-white rounded-xl shadow-md"><h3 className="mt-2 text-xl font-semibold text-gray-800">No sales recorded yet</h3><p className="mt-1 text-gray-500">Add a new sale from this batch.</p></div>)}
            </div>
            {editingSale && <SettleSalePaymentModal sale={editingSale} onSettle={handleSettleSalePayment} onClose={() => setEditingSale(null)} />}
        </div>
    );
};

const SelectMaterialForSalePage = ({ navigateTo }: { navigateTo: (page: Page) => void }) => {
    const { materials, getSalesForMaterialEntry } = useAppContext();

    const materialsInStock = useMemo(() => {
        return materials.map(entry => {
            const sales = getSalesForMaterialEntry(entry.id);
            const unitsSold = sales.reduce((acc, s) => acc + s.unitsSold, 0);
            const remainingUnits = entry.units - unitsSold;
            return { ...entry, remainingUnits };
        }).filter(entry => entry.remainingUnits > 0)
        .sort((a,b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    }, [materials, getSalesForMaterialEntry]);

    if (materialsInStock.length === 0) {
        return (<div className="text-center py-16 bg-white rounded-xl shadow-md"><MaterialsIcon active={false} /><h3 className="mt-2 text-xl font-semibold text-gray-800">No Materials in Stock</h3><p className="mt-1 text-gray-500">You need to import materials before you can sell them.</p><button onClick={() => navigateTo({ name: 'add-material' })} className="mt-4 bg-blue-600 text-white font-bold py-2 px-6 rounded-lg shadow-md hover:bg-blue-700">+ Add Import</button></div>);
    }
    
    return (
        <div className="space-y-3">
            <p className="text-gray-600 mb-4">Select a batch of material to record a sale from.</p>
            {materialsInStock.map(entry => (
                <div key={entry.id} className="bg-white p-4 rounded-xl shadow-md cursor-pointer hover:shadow-lg transition-shadow" onClick={() => navigateTo({name: 'add-material-sale', materialEntryId: entry.id})}>
                    <div className="flex justify-between items-start">
                        <div><p className="font-bold text-lg text-gray-800">{entry.materialName}</p><p className="text-sm text-gray-500">Imported: {new Date(entry.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</p>{entry.supplier && <p className="text-xs text-gray-400">Supplier: {entry.supplier}</p>}</div>
                        <div className="text-right"><p className="font-bold text-lg text-green-600">{entry.remainingUnits.toLocaleString()} units</p><p className="text-sm text-gray-500">in stock</p></div>
                    </div>
                </div>
            ))}
        </div>
    );
};

const AddMaterialSalePage = ({ navigateTo, materialEntryId }: { navigateTo: (page: Page) => void, materialEntryId: string }) => {
    const { addMaterialSale, customers, getMaterialEntryById, getSalesForMaterialEntry } = useAppContext();
    const entry = getMaterialEntryById(materialEntryId);

    const sales = useMemo(() => getSalesForMaterialEntry(materialEntryId), [getSalesForMaterialEntry, materialEntryId]);
    const unitsSold = useMemo(() => sales.reduce((acc, s) => acc + s.unitsSold, 0), [sales]);
    const remainingUnits = entry ? entry.units - unitsSold : 0;
    
    const [formData, setFormData] = useState({ customerName: '', date: new Date().toISOString().split('T')[0], unitsSold: '', salePricePerUnit: '', amountPaid: '', notes: '' });
    const totalSaleAmount = useMemo(() => { const u = parseFloat(formData.unitsSold); const p = parseFloat(formData.salePricePerUnit); return !isNaN(u) && !isNaN(p) ? u * p : 0; }, [formData.unitsSold, formData.salePricePerUnit]);

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { const { name, value } = e.target; setFormData(prev => ({ ...prev, [name]: value })); };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        const { customerName, date, unitsSold, salePricePerUnit, amountPaid, notes } = formData;
        const customer = customers.find(c => c.name === customerName);
        if (!customer) { alert("Please select a valid customer."); return; }
        const units = parseFloat(unitsSold);
        if (isNaN(units) || units <= 0) { alert("Please enter a valid number of units sold."); return; }
        if (units > remainingUnits) { alert(`Cannot sell more than the remaining ${remainingUnits} units.`); return; }
        addMaterialSale({ materialEntryId, customerId: customer.id, date, unitsSold: units, salePricePerUnit: parseFloat(salePricePerUnit) || 0, amountPaid: parseFloat(amountPaid) || 0, notes: notes || undefined });
        navigateTo({ name: 'material-entry-detail', materialEntryId });
    };

    if (!entry) return <div>Material entry not found.</div>;

    return (
        <form onSubmit={handleSubmit} className="bg-white p-6 rounded-xl shadow-md space-y-6">
            <h3 className="text-lg font-bold border-b pb-2">Add Sale for {entry.materialName}</h3>
            <div className="bg-green-50 p-3 rounded-lg text-center"><p className="text-sm font-semibold text-green-800">Units in Stock</p><p className="text-2xl font-bold text-green-600">{remainingUnits.toLocaleString()}</p></div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div><label className={labelClasses}>Customer</label><input list="customer-list" name="customerName" value={formData.customerName} onChange={handleChange} className={inputClasses} placeholder="Type or select customer" required /><datalist id="customer-list">{customers.map(c => <option key={c.id} value={c.name} />)}</datalist></div>
                <div><label className={labelClasses}>Date of Sale</label><input type="date" name="date" value={formData.date} onChange={handleChange} className={inputClasses} required /></div>
                <div><label className={labelClasses}>Units Sold</label><input type="number" name="unitsSold" value={formData.unitsSold} onChange={handleChange} min="0.01" max={remainingUnits} step="0.01" placeholder="e.g., 10" className={inputClasses} required /></div>
                <div><label className={labelClasses}>Sale Price per Unit (₹)</label><input type="number" name="salePricePerUnit" value={formData.salePricePerUnit} onChange={handleChange} min="0" step="0.01" placeholder="e.g., 5000" className={inputClasses} required /></div>
                <div className="md:col-span-2"><div className="bg-blue-50 p-3 rounded-lg text-center"><p className="text-sm font-semibold text-blue-800">Total Sale Amount</p><p className="text-2xl font-bold text-blue-600">{new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(totalSaleAmount)}</p></div></div>
                 <div><label className={labelClasses}>Amount Paid by Customer (₹)</label><input type="number" name="amountPaid" value={formData.amountPaid} onChange={handleChange} min="0" step="0.01" placeholder="e.g., 20000" className={inputClasses} /></div>
                <div className="md:col-span-2"><label className={labelClasses}>Notes (Optional)</label><textarea name="notes" value={formData.notes} onChange={handleChange} placeholder="Add any notes about this sale..." className={inputClasses + " h-24"} /></div>
            </div>
            <button type="submit" className="w-full bg-blue-600 text-white font-bold py-3 px-4 rounded-lg shadow-md hover:bg-blue-700">Save Sale</button>
        </form>
    );
};

// Helper function to compress images
const compressImage = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
        const MAX_SIZE_BYTES = 2.5 * 1024 * 1024; // 2.5MB
        if (file.size <= MAX_SIZE_BYTES) { const reader = new FileReader(); reader.readAsDataURL(file); reader.onload = () => resolve(reader.result as string); reader.onerror = () => reject(new Error('File reading failed.')); return; }
        const img = new Image(); img.src = URL.createObjectURL(file);
        img.onload = () => {
            const canvas = document.createElement('canvas'); const ctx = canvas.getContext('2d'); if (!ctx) { reject(new Error('Could not get canvas context')); return; }
            const MAX_WIDTH = 1920; const MAX_HEIGHT = 1080; let { width, height } = img;
            if (width > height) { if (width > MAX_WIDTH) { height = height * (MAX_WIDTH / width); width = MAX_WIDTH; } } else { if (height > MAX_HEIGHT) { width = width * (MAX_HEIGHT / height); height = MAX_HEIGHT; } }
            canvas.width = width; canvas.height = height; ctx.drawImage(img, 0, 0, width, height);
            canvas.toBlob((blob) => { if (!blob) { reject(new Error('Canvas to Blob conversion failed')); return; } const reader = new FileReader(); reader.readAsDataURL(blob); reader.onload = () => resolve(reader.result as string); reader.onerror = () => reject(new Error('Reading compressed image blob failed.')); }, 'image/jpeg', 0.8);
            URL.revokeObjectURL(img.src);
        };
        img.onerror = () => reject(new Error(`Failed to load image: ${file.name}`));
    });
};

const AddLoadPage = ({ navigateTo, loadId }: { navigateTo: (page: Page) => void, loadId?: string }) => {
    const { addLoad, updateLoad, getLoadById, customers, drivers, trucks, getCustomerById, getDriverById, getTruckById } = useAppContext();
    const isEditMode = !!loadId;
    const galleryInputRef = useRef<HTMLInputElement>(null);
    const cameraInputRef = useRef<HTMLInputElement>(null);
    const [formData, setFormData] = useState({ customerName: '', driverName: '', truckNumber: '', pickupLocation: '', deliveryLocation: '', pickupDateTime: '', deliveryDateTime: '', totalAmount: '', customerAdvance: '', driverWages: '', status: LoadStatus.Active, commodity: '', weight: '', notes: '' });
    const [expenses, setExpenses] = useState<{ category: string, amount: string, description: string }[]>([{ category: 'Diesel', amount: '', description: '' }]);
    const [photos, setPhotos] = useState<string[]>([]);
    const [driverPayments, setDriverPayments] = useState<{ amount: number; date: string; method: string }[]>([]);

    useEffect(() => {
        if (isEditMode && loadId) {
            const loadToEdit = getLoadById(loadId);
            if (loadToEdit) {
                const customer = getCustomerById(loadToEdit.customerId); const driver = getDriverById(loadToEdit.driverId); const truck = getTruckById(loadToEdit.truckId);
                setFormData({ customerName: customer?.name || '', driverName: driver?.name || '', truckNumber: truck?.number || '', pickupLocation: loadToEdit.pickupLocation, deliveryLocation: loadToEdit.deliveryLocation, pickupDateTime: loadToEdit.pickupDateTime, deliveryDateTime: loadToEdit.deliveryDateTime || '', totalAmount: String(loadToEdit.totalAmount), customerAdvance: String(loadToEdit.customerAdvance), driverWages: String(loadToEdit.driverWages), status: loadToEdit.status, commodity: loadToEdit.commodity || '', weight: loadToEdit.weight ? String(loadToEdit.weight) : '', notes: loadToEdit.notes || '' });
                if (loadToEdit.expenses && loadToEdit.expenses.length > 0) {
                    setExpenses(loadToEdit.expenses.map(e => ({ category: e.category, amount: String(e.amount), description: e.description || '' })));
                } else {
                    setExpenses([]);
                }
                setPhotos(loadToEdit.photos || []);
                setDriverPayments(loadToEdit.driverPayments || []);
            }
        }
    }, [isEditMode, loadId, getLoadById, getCustomerById, getDriverById, getTruckById]);


    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => { const { name, value } = e.target; setFormData(prev => ({ ...prev, [name]: value })); };
    const handleExpenseChange = (index: number, field: 'category' | 'amount' | 'description', value: string) => { const newExpenses = [...expenses]; newExpenses[index][field] = value; setExpenses(newExpenses); };
    const addExpenseRow = () => { setExpenses([...expenses, { category: EXPENSE_CATEGORIES[0], amount: '', description: '' }]); };
    const removeExpenseRow = (indexToRemove: number) => { setExpenses(prev => prev.filter((_, index) => index !== indexToRemove)); };

    const handlePhotoSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const files = event.target.files; if (!files) return;
        const processingPromises = Array.from(files).map((file: File) => compressImage(file).catch(error => { console.error("Error compressing image:", error); alert(`Failed to process image: ${file.name}`); return null; }));
        const newPhotos = (await Promise.all(processingPromises)).filter((p): p is string => p !== null);
        setPhotos(prev => [...prev, ...newPhotos]);
        event.target.value = '';
    };

    const removePhoto = (indexToRemove: number) => { setPhotos(prev => prev.filter((_, index) => index !== indexToRemove)); };
    
    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        const { customerName, driverName, truckNumber, pickupLocation, deliveryLocation, pickupDateTime, totalAmount, customerAdvance, ...rest } = formData;
        const customer = customers.find(c => c.name === customerName); const driver = drivers.find(d => d.name === driverName); const truck = trucks.find(t => t.number === truckNumber);
        if (!customer || !driver || !truck) { alert("Please select a valid customer, driver, and truck from the suggestions."); return; }
        if (!pickupLocation || !deliveryLocation || !pickupDateTime || !totalAmount || !customerAdvance) { alert("Please fill all the required fields in Trip Details and Financials."); return; }
        
        const advanceAmount = parseFloat(customerAdvance) || 0;
        const finalExpenses: Expense[] = expenses
            .filter(e => parseFloat(e.amount) > 0)
            .map(e => ({
                id: `exp-${Date.now()}-${Math.random()}`,
                category: e.category,
                amount: parseFloat(e.amount),
                description: e.description || undefined,
            }));

        const loadData: Omit<Load, 'id'> = { customerId: customer.id, driverId: driver.id, truckId: truck.id, pickupLocation, deliveryLocation, pickupDateTime, deliveryDateTime: rest.deliveryDateTime || undefined, totalAmount: parseFloat(totalAmount), customerAdvance: advanceAmount, driverWages: parseFloat(rest.driverWages) || 0, expenses: finalExpenses, status: rest.status, commodity: rest.commodity || undefined, weight: rest.weight ? parseFloat(rest.weight) : undefined, notes: rest.notes || undefined, photos: photos, customerPayments: [], driverPayments: [] };
        
        if (isEditMode && loadId) {
             const loadToEdit = getLoadById(loadId);
            if (loadToEdit) {
                let updatedPayments = loadToEdit.customerPayments || [];
                const newTotalAdvance = parseFloat(formData.customerAdvance) || 0;
                if (newTotalAdvance !== loadToEdit.customerAdvance) {
                    updatedPayments = [{ amount: newTotalAdvance, date: formData.pickupDateTime, method: 'Advance' }];
                }
                updateLoad({ ...loadData, id: loadId, driverPayments, customerAdvance: newTotalAdvance, customerPayments: updatedPayments });
            }
        } else {
             const initialPayment = { amount: advanceAmount, date: pickupDateTime, method: 'Advance' };
             addLoad({ ...loadData, customerPayments: [initialPayment] });
        }
        navigateTo({ name: 'loads' });
    };

    return (
        <form onSubmit={handleSubmit} className="bg-white p-6 rounded-xl shadow-md space-y-6">
            <h3 className="text-lg font-bold border-b pb-2">Trip Details</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div><label className={labelClasses}>Customer</label><input list="customer-list" name="customerName" value={formData.customerName} onChange={handleChange} className={inputClasses} placeholder="Type or select customer" required /><datalist id="customer-list">{customers.map(c => <option key={c.id} value={c.name} />)}</datalist></div>
                <div><label className={labelClasses}>Driver</label><input list="driver-list" name="driverName" value={formData.driverName} onChange={handleChange} className={inputClasses} placeholder="Type or select driver" required /><datalist id="driver-list">{drivers.map(d => <option key={d.id} value={d.name} />)}</datalist></div>
                <div><label className={labelClasses}>Truck</label><input list="truck-list" name="truckNumber" value={formData.truckNumber} onChange={handleChange} className={inputClasses} placeholder="Type or select truck" required /><datalist id="truck-list">{trucks.map(t => <option key={t.id} value={t.number} />)}</datalist></div>
                <div><label className={labelClasses}>Pickup Date & Time</label><input type="datetime-local" name="pickupDateTime" value={formData.pickupDateTime} onChange={handleChange} className={inputClasses} required /></div>
                <div><label className={labelClasses}>Delivery Date & Time (Optional)</label><input type="datetime-local" name="deliveryDateTime" value={formData.deliveryDateTime} onChange={handleChange} className={inputClasses} /></div>
                <div><label className={labelClasses}>Pickup Location</label><input type="text" name="pickupLocation" value={formData.pickupLocation} onChange={handleChange} placeholder="Enter pickup location" className={inputClasses} required /></div>
                <div><label className={labelClasses}>Delivery Location</label><input type="text" name="deliveryLocation" value={formData.deliveryLocation} onChange={handleChange} placeholder="Enter delivery location" className={inputClasses} required /></div>
            </div>
            <h3 className="text-lg font-bold border-b pb-2 pt-4">Financials & Expenses</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div><label className={labelClasses}>Total Amount (₹)</label><input type="number" name="totalAmount" value={formData.totalAmount} onChange={handleChange} placeholder="e.g., 7500" className={inputClasses} required /></div>
                <div><label className={labelClasses}>Customer Advance (₹)</label><input type="number" name="customerAdvance" value={formData.customerAdvance} onChange={handleChange} placeholder="e.g., 2000" className={inputClasses} required /></div>
                <div className="md:col-span-2"><label className={labelClasses}>Driver Wages (₹)</label><input type="number" name="driverWages" value={formData.driverWages} onChange={handleChange} placeholder="e.g., 1000" className={inputClasses} /></div>
            </div>
            
            <h4 className="text-md font-semibold text-gray-700 -mb-2">Trip Expenses</h4>
            <div className="space-y-3 p-3 bg-gray-50 rounded-lg border">
                {expenses.map((exp, index) => (
                    <div key={index} className="grid grid-cols-[1fr_1fr_auto] gap-2 items-start">
                        <select value={exp.category} onChange={(e) => handleExpenseChange(index, 'category', e.target.value)} className={selectClasses}>
                            {EXPENSE_CATEGORIES.map(cat => <option key={cat} value={cat}>{cat}</option>)}
                        </select>
                        <input type="number" value={exp.amount} onChange={(e) => handleExpenseChange(index, 'amount', e.target.value)} placeholder="Amount (₹)" className={inputClasses} />
                        <button type="button" onClick={() => removeExpenseRow(index)} className="text-red-500 hover:bg-red-100 p-3 rounded-lg font-bold text-xl leading-none mt-1" aria-label="Remove Expense">&times;</button>
                    </div>
                ))}
                <button type="button" onClick={addExpenseRow} className="w-full text-blue-600 font-semibold p-2 rounded-lg hover:bg-blue-50 border-2 border-dashed mt-2">+ Add Expense Row</button>
            </div>


            <h3 className="text-lg font-bold border-b pb-2 pt-4">Other Details</h3>
             <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div><label className={labelClasses}>Commodity (Optional)</label><input type="text" name="commodity" value={formData.commodity} onChange={handleChange} placeholder="e.g., Steel" className={inputClasses} /></div>
                <div><label className={labelClasses}>Weight (tons) (Optional)</label><input type="number" name="weight" value={formData.weight} onChange={handleChange} placeholder="e.g., 15.5" className={inputClasses} /></div>
                <div><label className={labelClasses}>Status</label><select name="status" value={formData.status} onChange={handleChange} className={selectClasses} required>{Object.values(LoadStatus).map(s => <option key={s} value={s}>{s}</option>)}</select></div>
                <div className="md:col-span-2"><label className={labelClasses}>Notes (Optional)</label><textarea name="notes" value={formData.notes} onChange={handleChange} placeholder="Add any notes for this load..." className={inputClasses + " h-24"} /></div>
            </div>
            <h3 className="text-lg font-bold border-b pb-2 pt-4">Photos</h3>
            <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                    <button type="button" onClick={() => galleryInputRef.current?.click()} className="w-full text-center py-3 px-4 border-2 border-dashed border-gray-400 rounded-lg text-gray-600 hover:bg-gray-100 hover:border-blue-500 transition-all">Upload from Gallery</button>
                    <button type="button" onClick={() => cameraInputRef.current?.click()} className="w-full text-center py-3 px-4 border-2 border-dashed border-gray-400 rounded-lg text-gray-600 hover:bg-gray-100 hover:border-blue-500 transition-all">Take Photo</button>
                    <input type="file" ref={galleryInputRef} onChange={handlePhotoSelect} accept="image/*" multiple className="hidden" />
                    <input type="file" ref={cameraInputRef} onChange={handlePhotoSelect} accept="image/*" capture="environment" className="hidden" />
                </div>
                {photos.length > 0 && (<div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3">{photos.map((photo, index) => (<div key={index} className="relative group"><img src={photo} alt={`Load photo ${index + 1}`} className="w-full h-24 object-cover rounded-lg shadow-sm" /><button type="button" onClick={() => removePhoto(index)} className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full h-6 w-6 flex items-center justify-center text-xs font-bold opacity-0 group-hover:opacity-100 transition-opacity" aria-label="Remove photo">&times;</button></div>))}</div>)}
            </div>
            <button type="submit" className="w-full bg-blue-600 text-white font-bold py-3 px-4 rounded-lg shadow-md hover:bg-blue-700 mt-6">{isEditMode ? 'Update Load' : 'Add Load'}</button>
        </form>
    );
};

// --- AI CHAT COMPONENT ---
type ChatMessage = {
    role: 'user' | 'model';
    text: string;
    data?: any[];
    groundingChunks?: any[];
};

const AIChatModal = ({ isOpen, onClose, appData, currentPage, navigateTo }: { isOpen: boolean, onClose: () => void, appData: AppContextType, currentPage: Page, navigateTo: (page: Page) => void }) => {
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [input, setInput] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [isRecording, setIsRecording] = useState(false);
    const [isPlayingAudio, setIsPlayingAudio] = useState(false);
    const [suggestions, setSuggestions] = useState<string[]>([]);
    const [predefinedSuggestions, setPredefinedSuggestions] = useState<string[]>([]);
    const [coords, setCoords] = useState<{ latitude: number; longitude: number; } | null>(null);
    
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const speechRecognition = useRef<any | null>(null);
    const audioContext = useRef<AudioContext | null>(null);
    const voiceInputDetected = useRef(false);

    const handleNavigation = (pageName: string, entityName?: string) => {
        if (entityName) {
            let entityId: string | undefined;
            let detailPageName: Page['name'] | undefined;

            if (pageName === 'customer-detail') {
                const customer = appData.customers.find(c => c.name.toLowerCase() === entityName.toLowerCase());
                entityId = customer?.id;
                detailPageName = 'customer-detail';
            } else if (pageName === 'driver-detail') {
                const driver = appData.drivers.find(d => d.name.toLowerCase() === entityName.toLowerCase());
                entityId = driver?.id;
                detailPageName = 'driver-detail';
            } else if (pageName === 'truck-detail') {
                const truck = appData.trucks.find(t => t.number.toLowerCase() === entityName.toLowerCase());
                entityId = truck?.id;
                detailPageName = 'truck-detail';
            }

            if (detailPageName && entityId) {
                if (detailPageName === 'customer-detail') navigateTo({ name: 'customer-detail', customerId: entityId });
                else if (detailPageName === 'driver-detail') navigateTo({ name: 'driver-detail', driverId: entityId });
                else if (detailPageName === 'truck-detail') navigateTo({ name: 'truck-detail', truckId: entityId });
            } else {
                 console.warn(`Could not find entity "${entityName}" for page "${pageName}". Falling back to list page.`);
                 const listPage = pageName.split('-')[0] + 's';
                 if (['customers', 'drivers', 'trucks'].includes(listPage)) {
                      navigateTo({ name: listPage as any });
                 }
            }
        } else if (['dashboard', 'loads', 'materials', 'customers', 'drivers', 'trucks'].includes(pageName)) {
            navigateTo({ name: pageName as any });
        }
    };

    useEffect(() => {
        const SpeechRecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (SpeechRecognitionAPI) {
            speechRecognition.current = new SpeechRecognitionAPI();
            speechRecognition.current.continuous = false;
            speechRecognition.current.interimResults = false;
            speechRecognition.current.lang = 'te-IN';

            speechRecognition.current.onresult = (event: any) => {
                const transcript = event.results[0][0].transcript;
                setInput(prev => (prev ? prev + ' ' : '') + transcript);
                voiceInputDetected.current = true;
            };
            speechRecognition.current.onend = () => setIsRecording(false);
            speechRecognition.current.onerror = (event: any) => {
                console.error('Speech recognition error:', event.error);
                alert(`Speech recognition error: ${event.error}. Please ensure microphone permission is granted.`);
                setIsRecording(false);
            };
        } else {
            console.warn("Speech Recognition API not supported in this browser.");
        }
    }, []);

    useEffect(() => {
        if (isOpen) {
            setMessages([{ role: 'model', text: 'Hello! I am TranspoBot. How can I help you today?\n\nనమస్కారం! నేను ట్రాన్స్‌పోబోట్‌ని. నేను మీకు ఎలా సహాయపడగలను?' }]);
            navigator.geolocation.getCurrentPosition(
                (position) => setCoords({ latitude: position.coords.latitude, longitude: position.coords.longitude }),
                (error) => console.warn(`Geolocation error: ${error.message}`)
            );

            if (currentPage.name === 'customer-detail') {
                const customer = appData.getCustomerById(currentPage.customerId);
                if (customer) setPredefinedSuggestions([`Show a full summary for ${customer.name}`, `What is the total balance for ${customer.name}?`, `List active loads for ${customer.name}.`]);
            } else {
                 setPredefinedSuggestions(['How many active loads are there?', 'Which customer owes the most?', 'List all completed loads this month.']);
            }

            if (!audioContext.current) {
                try {
                   audioContext.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
                } catch(e) { console.error("Web Audio API is not supported in this browser.", e); }
            }
        }
    }, [isOpen, currentPage.name, appData]);

    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages, isLoading]);
    
    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const value = e.target.value;
        setInput(value);
        voiceInputDetected.current = false;
        if (predefinedSuggestions.length > 0) setPredefinedSuggestions([]);

        if (value.includes('@')) {
            const query = value.split('@').pop()?.toLowerCase() || '';
            const customerSuggestions = appData.customers.filter(c => c.name.toLowerCase().includes(query)).map(c => c.name);
            const driverSuggestions = appData.drivers.filter(d => d.name.toLowerCase().includes(query)).map(d => d.name);
            setSuggestions([...new Set([...customerSuggestions, ...driverSuggestions])].slice(0, 5));
        } else {
            setSuggestions([]);
        }
    };

    const applySuggestion = (suggestion: string) => {
        setInput(prev => prev.substring(0, prev.lastIndexOf('@') + 1) + suggestion + ' ');
        setSuggestions([]);
        document.querySelector<HTMLInputElement>('#ai-chat-input')?.focus();
    };

    const generateAndPlayAudio = async (text: string) => {
        if (!text || !audioContext.current) return;
        if (audioContext.current.state === 'suspended') {
            await audioContext.current.resume();
        }
        setIsPlayingAudio(true);
        try {
            const ai = new GoogleGenAI({ apiKey: process.env.API_KEY as string });
            const response = await ai.models.generateContent({
                model: "gemini-2.5-flash-preview-tts",
                contents: [{ parts: [{ text }] }],
                config: {
                    responseModalities: [Modality.AUDIO],
                    speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } },
                },
            });
            const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
            if (base64Audio && audioContext.current) {
                const audioBuffer = await decodeAudioData(decode(base64Audio), audioContext.current, 24000, 1);
                const source = audioContext.current.createBufferSource();
                source.buffer = audioBuffer;
                source.connect(audioContext.current.destination);
                source.start();
                source.onended = () => setIsPlayingAudio(false);
            } else { setIsPlayingAudio(false); }
        } catch (error) {
            console.error("Error generating speech:", error);
            setIsPlayingAudio(false);
        }
    };

    const handleSend = async () => {
        if (!input.trim() || isLoading) return;
        const wasVoiceInput = voiceInputDetected.current;
        voiceInputDetected.current = false;
        const userMessage: ChatMessage = { role: 'user', text: input };
        const newMessages = [...messages, userMessage];
        setMessages(newMessages);
        setInput('');
        setSuggestions([]);
        setPredefinedSuggestions([]);
        setIsLoading(true);

        try {
            const historyForAPI = newMessages.slice(1).map(msg => ({ role: msg.role, parts: [{ text: msg.text }] }));
            const ai = new GoogleGenAI({ apiKey: process.env.API_KEY as string });
            
            const systemInstruction = `You are "TranspoBot", an expert AI assistant for a transport management application. Your goal is to provide concise, accurate answers based ONLY on the JSON data provided: ${JSON.stringify(appData)}. You can understand both English and Telugu.
**Functionalities:**
1.  **Data Queries:** Answer questions about loads, customers, drivers, trucks, finances, etc. If asked for data, you can respond with a JSON object inside a markdown code block (\`\`\`json ... \`\`\`).
2.  **Navigation:** If the user asks to navigate (e.g., "open loads", "show me drivers", "get me there"), respond ONLY with a JSON object in this specific format: \`{"action": "navigate", "page": "page-name", "entityName": "optional-entity-name"}\`.
    *   Valid \`page\` values for lists: 'dashboard', 'loads', 'materials', 'customers', 'drivers', 'trucks'.
    *   Valid \`page\` values for details: 'customer-detail', 'driver-detail', 'truck-detail'.
    *   \`entityName\` should be the exact name of the customer, driver, or truck number from the data.
3.  **General & Grounded Info:** For general questions or location-based queries (like "good restaurants near..."), use your knowledge and the provided Google Maps grounding information.
**Rules:**
- Be conversational and friendly.
- For navigation requests, do NOT add any extra text outside the required JSON object.
- Always use the provided data as the single source of truth for business-related questions.`;
            
            const modelConfig: any = { model: 'gemini-2.5-flash', contents: historyForAPI, config: { systemInstruction, tools: [{ googleMaps: {} }] } };
            if (coords) modelConfig.config.toolConfig = { retrievalConfig: { latLng: { latitude: coords.latitude, longitude: coords.longitude } } };

            const result = await ai.models.generateContent(modelConfig);
            const responseText = result.text || "Sorry, I couldn't process that.";
            const groundingChunks = result.candidates?.[0]?.groundingMetadata?.groundingChunks;
            
            let data: any[] | undefined;
            let isAction = false;
            try {
                const potentialAction = JSON.parse(responseText);
                if (potentialAction.action === 'navigate') {
                    isAction = true;
                    const { page, entityName } = potentialAction;
                    handleNavigation(page, entityName);
                    const confirmationText = `Navigating to ${entityName ? `${entityName}'s page` : page}...`;
                    const modelMessage: ChatMessage = { role: 'model', text: confirmationText };
                    setMessages(prev => [...prev, modelMessage]);
                    if (wasVoiceInput) generateAndPlayAudio(confirmationText);
                    setTimeout(() => onClose(), 1500);
                }
            } catch (e) { /* Not a navigation action */ }

            if (!isAction) {
                 if (responseText.includes('```json')) {
                    const jsonString = responseText.split('```json')[1].split('```')[0].trim();
                    try { data = JSON.parse(jsonString); } catch (e) { console.error("AI returned invalid JSON:", e); }
                }
                const modelMessage: ChatMessage = { role: 'model', text: data ? "Here is the data you requested:" : responseText, data: data, groundingChunks: groundingChunks };
                setMessages(prev => [...prev, modelMessage]);
                if (wasVoiceInput) generateAndPlayAudio(modelMessage.text);
            }
        } catch (error) {
            console.error("Error calling Gemini API:", error);
            setMessages(prev => [...prev, { role: 'model', text: 'An error occurred. Please try again.' }]);
        } finally {
            setIsLoading(false);
        }
    };
    
    const handleAIDownload = (data: any[], query: string) => {
        if (!data || data.length === 0) return;
        const headers = Object.keys(data[0]);
        const body = data.map(row => headers.map(header => row[header]));
        const filename = query.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 30);
        downloadPdf(`AI Report: ${query}`, headers, body, `ai_report_${filename}`);
    };

    const handleToggleRecording = () => {
        if (isRecording) {
            speechRecognition.current?.stop();
        } else {
            if (speechRecognition.current) {
                speechRecognition.current?.start();
                setIsRecording(true);
            } else {
                alert("Sorry, voice input is not supported on your browser.");
            }
        }
    };

    if (!isOpen) return null;
    
    return (
        <div className="fixed inset-0 bg-black bg-opacity-50 z-40 flex items-center justify-center p-4" onClick={onClose}>
            <div className="bg-white w-full max-w-2xl h-[90vh] rounded-2xl shadow-2xl flex flex-col" onClick={e => e.stopPropagation()}>
                <header className="p-4 border-b flex justify-between items-center bg-gray-50 rounded-t-2xl">
                    <h2 className="text-xl font-bold text-gray-800 flex items-center"><ChatIcon className="mr-2 text-purple-600"/>TranspoBot Assistant</h2>
                    <button onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl font-bold">&times;</button>
                </header>
                <main className="flex-grow p-4 overflow-y-auto bg-gray-100">
                    <div className="space-y-4">
                        {messages.map((msg, index) => (
                            <div key={index} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                                <div className={`max-w-md p-3 rounded-xl ${msg.role === 'user' ? 'bg-blue-600 text-white' : 'bg-white text-gray-800 shadow-sm'}`}>
                                    <p className="whitespace-pre-wrap">{msg.text}</p>
                                    {msg.data && (
                                        <div className="mt-2 pt-2 border-t border-gray-200">
                                            <div className="overflow-x-auto max-h-60 bg-gray-50 p-2 rounded-md"><table className="w-full text-sm text-left"><thead className="bg-gray-200"><tr className="text-xs text-gray-600 uppercase">{Object.keys(msg.data[0]).map(h => <th key={h} className="py-2 px-3">{h}</th>)}</tr></thead><tbody>{msg.data.slice(0, 10).map((row, i) => <tr key={i} className="border-b">{Object.values(row).map((val: any, j) => <td key={j} className="py-2 px-3">{String(val)}</td>)}</tr>)}</tbody></table>{msg.data.length > 10 && <p className="text-center text-xs text-gray-500 mt-2">Showing first 10 of {msg.data.length} results.</p>}</div>
                                            <button onClick={() => handleAIDownload(msg.data!, messages[index-1]?.text || 'report')} className="w-full mt-2 bg-green-600 text-white font-bold py-2 px-4 rounded-lg shadow-sm hover:bg-green-700 flex items-center justify-center text-sm"><DownloadIcon className="h-4 w-4 mr-2"/> Download as PDF</button>
                                        </div>
                                    )}
                                    {msg.groundingChunks && msg.groundingChunks.length > 0 && (
                                        <div className="mt-2 pt-2 border-t border-gray-200">
                                            <h4 className="text-xs font-semibold text-gray-500 mb-1">Sources:</h4>
                                            <ul className="list-none space-y-1">
                                                {msg.groundingChunks.map((chunk, i) => (
                                                    (chunk.maps?.uri) && (
                                                        <li key={i}>
                                                            <a href={chunk.maps.uri} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-500 hover:underline bg-blue-50 p-1 rounded-md inline-block">
                                                                {chunk.maps.title || 'View on Google Maps'}
                                                            </a>
                                                        </li>
                                                    )
                                                ))}
                                            </ul>
                                        </div>
                                    )}
                                </div>
                            </div>
                        ))}
                        {isLoading && (<div className="flex justify-start"><div className="max-w-md p-3 rounded-xl bg-white text-gray-800 shadow-sm"><div className="flex items-center space-x-2"><div className="w-2 h-2 bg-gray-500 rounded-full animate-pulse"></div><div className="w-2 h-2 bg-gray-500 rounded-full animate-pulse [animation-delay:0.2s]"></div><div className="w-2 h-2 bg-gray-500 rounded-full animate-pulse [animation-delay:0.4s]"></div></div></div></div>)}
                        <div ref={messagesEndRef} />
                    </div>
                </main>
                <footer className="p-4 border-t bg-white rounded-b-2xl">
                     {input.length === 0 && predefinedSuggestions.length > 0 && (<div className="flex flex-wrap gap-2 mb-2">{predefinedSuggestions.map((s, i) => (<button key={i} onClick={() => { setInput(s); setPredefinedSuggestions([]); }} className="px-3 py-1.5 bg-gray-200 text-gray-700 text-sm rounded-full hover:bg-gray-300">{s}</button>))}</div>)}
                    <div className="relative">
                        {suggestions.length > 0 && (
                            <div className="absolute bottom-full left-0 right-0 bg-white border rounded-lg shadow-lg mb-1 z-10 max-h-40 overflow-y-auto">{suggestions.map((s, i) => (<button key={i} onClick={() => applySuggestion(s)} className="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100">{s}</button>))}</div>
                        )}
                        <div className="flex items-center space-x-2">
                            <input id="ai-chat-input" type="text" value={input} onChange={handleInputChange} onKeyPress={e => e.key === 'Enter' && handleSend()} placeholder="Ask or tap the mic to speak..." className="w-full p-3 bg-gray-100 text-black border-2 border-gray-300 rounded-lg font-medium focus:outline-none focus:ring-2 focus:ring-blue-500" disabled={isLoading} />
                            <button onClick={handleToggleRecording} disabled={isLoading} className={`p-3 rounded-lg shadow-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${isRecording ? 'bg-red-600 text-white' : 'bg-gray-600 hover:bg-gray-700 text-white'}`}><MicrophoneIcon isRecording={isRecording} /></button>
                            <button onClick={handleSend} disabled={isLoading || !input.trim()} className="bg-blue-600 text-white font-bold p-3 rounded-lg shadow-md hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"><svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg></button>
                        </div>
                    </div>
                </footer>
            </div>
        </div>
    );
};

// --- LIVE CONVERSATION COMPONENT ---
type Transcript = {
    speaker: 'user' | 'model';
    text: string;
    isFinal: boolean;
};

const LiveConversationModal = ({ isOpen, onClose, appData }: { isOpen: boolean; onClose: () => void; appData: AppContextType; }) => {
    const [status, setStatus] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle');
    const [transcripts, setTranscripts] = useState<Transcript[]>([]);
    const transcriptEndRef = useRef<HTMLDivElement>(null);

    const sessionPromiseRef = useRef<Promise<any> | null>(null);
    const mediaStreamRef = useRef<MediaStream | null>(null);
    const inputAudioContextRef = useRef<AudioContext | null>(null);
    const outputAudioContextRef = useRef<AudioContext | null>(null);
    const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);
    const mediaStreamSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
    const outputSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
    const nextStartTimeRef = useRef(0);

    const stopConversation = () => {
        if (sessionPromiseRef.current) {
            sessionPromiseRef.current.then(session => session.close());
            sessionPromiseRef.current = null;
        }

        if (mediaStreamRef.current) {
            mediaStreamRef.current.getTracks().forEach(track => track.stop());
            mediaStreamRef.current = null;
        }
        
        if (scriptProcessorRef.current) {
            scriptProcessorRef.current.disconnect();
            scriptProcessorRef.current = null;
        }
        if (mediaStreamSourceRef.current) {
            mediaStreamSourceRef.current.disconnect();
            mediaStreamSourceRef.current = null;
        }

        outputSourcesRef.current.forEach(source => source.stop());
        outputSourcesRef.current.clear();

        if (inputAudioContextRef.current && inputAudioContextRef.current.state !== 'closed') inputAudioContextRef.current.close();
        if (outputAudioContextRef.current && outputAudioContextRef.current.state !== 'closed') outputAudioContextRef.current.close();
        
        inputAudioContextRef.current = null;
        outputAudioContextRef.current = null;

        setStatus('idle');
    };

    const startConversation = async () => {
        setStatus('connecting');
        setTranscripts([]);

        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            mediaStreamRef.current = stream;

            const ai = new GoogleGenAI({ apiKey: process.env.API_KEY as string });

            inputAudioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 16000 });
            outputAudioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
            
            const systemInstruction = `You are a helpful and friendly voice assistant for a transport business owner. Your name is TranspoBot. Use the provided data to answer questions. Keep your answers concise and conversational. The business data is: ${JSON.stringify(appData)}`;
            
            sessionPromiseRef.current = ai.live.connect({
                model: 'gemini-2.5-flash-native-audio-preview-09-2025',
                config: {
                    responseModalities: [Modality.AUDIO],
                    speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } } },
                    systemInstruction: systemInstruction,
                    inputAudioTranscription: {},
                    outputAudioTranscription: {},
                },
                callbacks: {
                    onopen: () => {
                        setStatus('connected');
                        const source = inputAudioContextRef.current!.createMediaStreamSource(stream);
                        mediaStreamSourceRef.current = source;
                        const scriptProcessor = inputAudioContextRef.current!.createScriptProcessor(4096, 1, 1);
                        scriptProcessorRef.current = scriptProcessor;

                        scriptProcessor.onaudioprocess = (audioProcessingEvent) => {
                            const inputData = audioProcessingEvent.inputBuffer.getChannelData(0);
                            const pcmBlob: Blob = {
                                data: encode(new Uint8Array(new Int16Array(inputData.map(x => x * 32768)).buffer)),
                                mimeType: 'audio/pcm;rate=16000',
                            };
                            sessionPromiseRef.current?.then((session) => {
                                session.sendRealtimeInput({ media: pcmBlob });
                            });
                        };
                        source.connect(scriptProcessor);
                        scriptProcessor.connect(inputAudioContextRef.current!.destination);
                    },
                    onmessage: async (message: LiveServerMessage) => {
                         if (message.serverContent?.inputTranscription) {
                            const text = message.serverContent.inputTranscription.text;
                            setTranscripts(prev => {
                                const last = prev[prev.length - 1];
                                if (last?.speaker === 'user' && !last.isFinal) {
                                    return [...prev.slice(0, -1), { ...last, text: last.text + text }];
                                }
                                return [...prev, { speaker: 'user', text, isFinal: false }];
                            });
                        }
                        if (message.serverContent?.outputTranscription) {
                            const text = message.serverContent.outputTranscription.text;
                             setTranscripts(prev => {
                                const last = prev[prev.length - 1];
                                if (last?.speaker === 'model' && !last.isFinal) {
                                    return [...prev.slice(0, -1), { ...last, text: last.text + text }];
                                }
                                return [...prev, { speaker: 'model', text, isFinal: false }];
                            });
                        }

                        if(message.serverContent?.turnComplete) {
                            setTranscripts(prev => prev.map(t => ({...t, isFinal: true})));
                        }

                        const base64Audio = message.serverContent?.modelTurn?.parts[0]?.inlineData.data;
                        if (base64Audio && outputAudioContextRef.current) {
                            const ctx = outputAudioContextRef.current;
                            nextStartTimeRef.current = Math.max(nextStartTimeRef.current, ctx.currentTime);
                            const audioBuffer = await decodeAudioData(decode(base64Audio), ctx, 24000, 1);
                            const source = ctx.createBufferSource();
                            source.buffer = audioBuffer;
                            source.connect(ctx.destination);
                            source.addEventListener('ended', () => outputSourcesRef.current.delete(source));
                            source.start(nextStartTimeRef.current);
                            nextStartTimeRef.current += audioBuffer.duration;
                            outputSourcesRef.current.add(source);
                        }
                        if (message.serverContent?.interrupted) {
                            outputSourcesRef.current.forEach(source => source.stop());
                            outputSourcesRef.current.clear();
                            nextStartTimeRef.current = 0;
                        }
                    },
                    onerror: (e: ErrorEvent) => {
                        console.error('Live session error:', e);
                        setStatus('error');
                        stopConversation();
                    },
                    onclose: () => {
                        stopConversation();
                    },
                },
            });

        } catch (error) {
            console.error('Failed to start conversation:', error);
            setStatus('error');
        }
    };
    
    useEffect(() => {
        if (!isOpen) {
            stopConversation();
        }
    }, [isOpen]);

    useEffect(() => {
        transcriptEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [transcripts]);
    
    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 bg-black bg-opacity-70 z-50 flex items-center justify-center p-4" onClick={onClose}>
            <div className="bg-white w-full max-w-2xl h-[90vh] rounded-2xl shadow-2xl flex flex-col" onClick={e => e.stopPropagation()}>
                <header className="p-4 border-b flex justify-between items-center bg-gray-50 rounded-t-2xl">
                    <h2 className="text-xl font-bold text-gray-800 flex items-center"><LiveIcon className="mr-2 text-red-600"/>Live Conversation</h2>
                    <button onClick={onClose} className="text-gray-500 hover:text-gray-800 text-2xl font-bold">&times;</button>
                </header>
                 <main className="flex-grow p-4 overflow-y-auto bg-gray-100">
                    <div className="space-y-4">
                        {transcripts.map((t, i) => (
                            <div key={i} className={`flex ${t.speaker === 'user' ? 'justify-end' : 'justify-start'}`}>
                                <div className={`p-3 rounded-xl max-w-md ${t.speaker === 'user' ? 'bg-blue-100 text-blue-900' : 'bg-white text-gray-800 shadow-sm'}`}>
                                    <span className="font-bold text-sm capitalize">{t.speaker}</span>
                                    <p className={`${t.isFinal ? '' : 'opacity-70'}`}>{t.text}</p>
                                </div>
                            </div>
                        ))}
                         <div ref={transcriptEndRef} />
                    </div>
                </main>
                <footer className="p-4 border-t bg-white rounded-b-2xl text-center">
                    {status === 'idle' && <button onClick={startConversation} className="bg-blue-600 text-white font-bold py-3 px-8 rounded-full shadow-lg hover:bg-blue-700">Start Conversation</button>}
                    {status === 'connecting' && <div className="text-gray-600 font-semibold">Connecting...</div>}
                    {status === 'connected' && <button onClick={stopConversation} className="bg-red-600 text-white font-bold py-3 px-8 rounded-full shadow-lg hover:bg-red-700 flex items-center mx-auto"><div className="w-3 h-3 bg-white rounded-full mr-2 animate-pulse"></div>Listening...</button>}
                    {status === 'error' && <div className="text-red-600 font-semibold">Connection Error. Please try again.</div>}
                </footer>
            </div>
        </div>
    );
};


// --- MAIN APP COMPONENT ---
export default function App() {
  const [page, setPage] = useState<Page>({ name: 'dashboard' });
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isLiveConversationOpen, setIsLiveConversationOpen] = useState(false);
  const navigateTo = (newPage: Page) => { setPage(newPage); window.scrollTo(0, 0); };
  
  const renderPage = () => {
    switch (page.name) {
      case 'dashboard': return <Layout title="Dashboard"><DashboardPage /></Layout>;
      case 'loads': return <Layout title="Loads"><LoadsPage navigateTo={navigateTo} /></Layout>;
      case 'add-load': return <Layout title={page.loadId ? "Edit Load" : "Add Load"} showBackButton onBack={() => navigateTo({ name: 'loads' })}><AddLoadPage navigateTo={navigateTo} loadId={page.loadId} /></Layout>;
      case 'customers': return <Layout title="Customers"><CustomersPage navigateTo={navigateTo} /></Layout>;
      case 'add-customer': return <Layout title="Add Customer" showBackButton onBack={() => navigateTo({ name: 'customers' })}><AddCustomerPage navigateTo={navigateTo} /></Layout>;
      case 'customer-detail': return <Layout title="Customer Details" showBackButton onBack={() => navigateTo({ name: 'customers' })}><CustomerDetailPage customerId={page.customerId} navigateTo={navigateTo} /></Layout>;
      case 'drivers': return <Layout title="Drivers"><DriversPage navigateTo={navigateTo} /></Layout>;
      case 'add-driver': return <Layout title="Add Driver" showBackButton onBack={() => navigateTo({ name: 'drivers' })}><AddDriverPage navigateTo={navigateTo} /></Layout>;
      case 'driver-detail': return <Layout title="Driver Details" showBackButton onBack={() => navigateTo({ name: 'drivers' })}><DriverDetailPage driverId={page.driverId} navigateTo={navigateTo} /></Layout>;
      case 'trucks': return <Layout title="Trucks"><TrucksPage navigateTo={navigateTo} /></Layout>;
      case 'add-truck': return <Layout title="Add Truck" showBackButton onBack={() => navigateTo({ name: 'trucks' })}><AddTruckPage navigateTo={navigateTo} /></Layout>;
      case 'truck-detail': return <Layout title="Truck Details" showBackButton onBack={() => navigateTo({ name: 'trucks' })}><TruckDetailPage truckId={page.truckId} navigateTo={navigateTo} /></Layout>;
      case 'materials': return <Layout title="Materials"><MaterialsPage navigateTo={navigateTo} /></Layout>;
      case 'add-material': return <Layout title="Add Material Entry" showBackButton onBack={() => navigateTo({ name: 'materials' })}><AddMaterialPage navigateTo={navigateTo} /></Layout>;
      case 'material-entry-detail': return <Layout title="Material Details" showBackButton onBack={() => navigateTo({ name: 'materials' })}><MaterialEntryDetailPage materialEntryId={page.materialEntryId} navigateTo={navigateTo} /></Layout>;
      case 'select-material-for-sale': return <Layout title="Select Material to Sell" showBackButton onBack={() => navigateTo({ name: 'materials' })}><SelectMaterialForSalePage navigateTo={navigateTo} /></Layout>;
      case 'add-material-sale': return <Layout title="Add Material Sale" showBackButton onBack={() => navigateTo({ name: 'materials' })}><AddMaterialSalePage materialEntryId={page.materialEntryId} navigateTo={navigateTo} /></Layout>;
      default: return <Layout title="Dashboard"><DashboardPage /></Layout>;
    }
  };

  const AppContent = () => {
    const appData = useAppContext();
    return (
        <div className="max-w-4xl mx-auto bg-white min-h-screen">
            {renderPage()}
            <BottomNav currentPage={page.name} navigateTo={navigateTo} />
            <div className="fixed bottom-20 right-5 flex flex-col gap-4 z-30">
                 <button
                    onClick={() => setIsLiveConversationOpen(true)}
                    className="bg-red-600 text-white p-4 rounded-full shadow-lg hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-2"
                    aria-label="Start Live Conversation"
                >
                    <LiveIcon />
                </button>
                <button
                    onClick={() => setIsChatOpen(true)}
                    className="bg-purple-600 text-white p-4 rounded-full shadow-lg hover:bg-purple-700 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:ring-offset-2"
                    aria-label="Open AI Assistant"
                >
                    <ChatIcon className="h-7 w-7" />
                </button>
            </div>
            <AIChatModal
                isOpen={isChatOpen}
                onClose={() => setIsChatOpen(false)}
                appData={appData}
                currentPage={page}
                navigateTo={navigateTo}
            />
            <LiveConversationModal 
                isOpen={isLiveConversationOpen}
                onClose={() => setIsLiveConversationOpen(false)}
                appData={appData}
            />
        </div>
    );
  }

  return ( <AppProvider><AppContent /></AppProvider> );
}