export interface Expense {
  id: string;
  category: string;
  amount: number;
  description?: string;
}

export interface Truck {
  id: string;
  number: string;
  model?: string;
  capacity?: number;
}

export interface Driver {
  id: string;
  name: string;
  phone: string;
  license?: string;
}

export interface Customer {
  id:string;
  name: string;
  phone: string;
  isTemporary: boolean;
}

export enum LoadStatus {
  Active = 'Active',
  Completed = 'Completed',
  Cancelled = 'Cancelled',
}

export interface CustomerPayment {
  amount: number;
  date: string;
  method: string;
}

export interface Load {
  id: string;
  customerId: string;
  driverId: string;
  truckId: string;
  
  pickupLocation: string;
  deliveryLocation: string;
  pickupDateTime: string;
  deliveryDateTime?: string;
  
  // Financials from customer
  totalAmount: number;
  customerAdvance: number;
  customerPayments?: CustomerPayment[];

  // Expenses - Refactored
  driverWages: number; // Total wage liability for the driver
  expenses: Expense[]; // Array of actual cash expenses for the trip
  driverPayments?: { amount: number; date: string; method: string }[]; // Payments to driver to settle balance

  status: LoadStatus;

  // Optional details
  commodity?: string;
  weight?: number;
  notes?: string;
  photos?: string[];
}

export interface MaterialEntry {
  id: string;
  materialName: string;
  date: string; // YYYY-MM-DD
  units: number;
  unitCost: number;
  totalCost: number;
  supplier?: string;
  notes?: string;
}

export interface MaterialSale {
  id: string;
  materialEntryId: string;
  customerId: string;
  date: string;
  unitsSold: number;
  salePricePerUnit: number;
  totalSaleAmount: number;
  amountPaid: number;
  payments?: CustomerPayment[];
  notes?: string;
}