const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'clinic_db.json');

function getInitialData() {
  return {
    nextTokenNumber: 103,
    triageQueue: [
      {
        tokenId: 'T-101',
        patientName: 'Ramesh Kumar',
        age: 54,
        language: 'Hinglish',
        symptoms: '3 din se tez bukhaar aur sookhi khansi (high fever & dry cough)',
        severity: 'MODERATE',
        redFlags: 'None',
        department: 'General Physician',
        timestamp: new Date(Date.now() - 18 * 60000).toISOString(),
        status: 'Waiting'
      },
      {
        tokenId: 'T-102',
        patientName: 'Lakshmi Amma',
        age: 63,
        language: 'Tanglish',
        symptoms: 'Chest tightness & high BP reading 165/95',
        severity: 'URGENT',
        redFlags: 'Chest tightness, hypertension',
        department: 'Emergency / General Physician',
        timestamp: new Date(Date.now() - 8 * 60000).toISOString(),
        status: 'In Triage'
      }
    ],
    appointments: [
      {
        appointmentId: 'APT-201',
        tokenId: 'T-101',
        patientName: 'Ramesh Kumar',
        department: 'General Physician',
        doctor: 'Dr. Ananya Sharma',
        slot: '10:30 AM',
        status: 'Confirmed'
      },
      {
        appointmentId: 'APT-202',
        tokenId: 'T-102',
        patientName: 'Lakshmi Amma',
        department: 'Emergency / General Physician',
        doctor: 'Dr. Karthik Raja',
        slot: 'Immediate',
        status: 'Priority'
      }
    ],
    pharmacy: [
      {
        id: 'MED-01',
        name: 'Paracetamol 650mg',
        aliases: ['paracetamol', 'dolo', 'crocin', 'bukhaar', 'fever', '650'],
        stock: 140,
        reorderLevel: 30,
        rack: 'A-1',
        priceInr: 12,
        unit: 'strip (10 tabs)'
      },
      {
        id: 'MED-02',
        name: 'Metformin 500mg',
        aliases: ['metformin', 'glycomet', 'sugar', 'diabetes', '500'],
        stock: 22,
        reorderLevel: 25,
        rack: 'B-2',
        priceInr: 18,
        unit: 'strip (15 tabs)'
      },
      {
        id: 'MED-03',
        name: 'ORS Powder (WHO Formula)',
        aliases: ['ors', 'electral', 'namak chini', 'dehydration', 'dast', 'loose motion'],
        stock: 85,
        reorderLevel: 20,
        rack: 'C-1',
        priceInr: 15,
        unit: 'sachet'
      },
      {
        id: 'MED-04',
        name: 'Azithromycin 500mg',
        aliases: ['azithromycin', 'azithral', 'antibiotic', 'khansi', 'throat'],
        stock: 42,
        reorderLevel: 15,
        rack: 'A-4',
        priceInr: 45,
        unit: 'strip (5 tabs)'
      },
      {
        id: 'MED-05',
        name: 'Amlodipine 5mg',
        aliases: ['amlodipine', 'bp', 'blood pressure', 'stamlo'],
        stock: 64,
        reorderLevel: 20,
        rack: 'B-1',
        priceInr: 14,
        unit: 'strip (15 tabs)'
      },
      {
        id: 'MED-06',
        name: 'Cetirizine 10mg',
        aliases: ['cetirizine', 'zukam', 'cold', 'allergy', 'sardi'],
        stock: 95,
        reorderLevel: 25,
        rack: 'A-2',
        priceInr: 9,
        unit: 'strip (10 tabs)'
      },
      {
        id: 'MED-07',
        name: 'Pantoprazole 40mg',
        aliases: ['pantoprazole', 'pan-d', 'gas', 'acidity', 'pet'],
        stock: 19,
        reorderLevel: 20,
        rack: 'C-3',
        priceInr: 22,
        unit: 'strip (10 tabs)'
      },
      {
        id: 'MED-08',
        name: 'Amoxicillin 500mg',
        aliases: ['amoxicillin', 'mox', 'infection'],
        stock: 50,
        reorderLevel: 15,
        rack: 'A-5',
        priceInr: 38,
        unit: 'strip (10 caps)'
      }
    ],
    dispenseLog: [
      {
        id: 'TXN-901',
        medicineName: 'Paracetamol 650mg',
        quantity: 2,
        patientName: 'Sita Devi',
        totalInr: 24,
        timestamp: new Date(Date.now() - 25 * 60000).toISOString(),
        lowStockAlert: false
      }
    ],
    voiceNotes: [
      {
        id: 'NOTE-1',
        patientName: 'Ramesh Kumar',
        language: 'Hinglish',
        summary: 'Subah-shaam khane ke baad 1 Paracetamol 650mg lein aur garam paani piyen. Agar 2 din mein bukhaar kam na ho toh wapas aayen.',
        timestamp: new Date(Date.now() - 15 * 60000).toISOString()
      }
    ]
  };
}

function ensureDb() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_PATH)) {
    fs.writeFileSync(DB_PATH, JSON.stringify(getInitialData(), null, 2));
  }
}

function readDb() {
  ensureDb();
  return JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
}

function writeDb(data) {
  ensureDb();
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
}

function resetDb() {
  const initial = getInitialData();
  writeDb(initial);
  return initial;
}

function findMedicine(pharmacy, query) {
  const q = String(query || '').toLowerCase().trim();
  if (!q) return null;
  return (
    pharmacy.find((m) => m.name.toLowerCase() === q) ||
    pharmacy.find((m) => m.name.toLowerCase().includes(q)) ||
    pharmacy.find((m) => m.aliases.some((a) => q.includes(a) || a.includes(q)))
  );
}

function triagePatient(args = {}) {
  const db = readDb();
  const tokenId = `T-${db.nextTokenNumber++}`;
  const severity = String(args.severity || 'MODERATE').toUpperCase();
  const validSeverity = ['URGENT', 'MODERATE', 'ROUTINE'].includes(severity) ? severity : 'MODERATE';
  const entry = {
    tokenId,
    patientName: args.patient_name || 'Walk-in Patient',
    age: Number(args.age) || 35,
    language: args.language || 'Hinglish',
    symptoms: args.symptoms || 'General consultation',
    severity: validSeverity,
    redFlags: args.red_flags || 'None',
    department: validSeverity === 'URGENT' ? 'Emergency / General Physician' : (args.department || 'General Physician'),
    timestamp: new Date().toISOString(),
    status: validSeverity === 'URGENT' ? 'Priority Triage' : 'Waiting'
  };
  db.triageQueue.unshift(entry);
  writeDb(db);
  return {
    success: true,
    action: 'triage_patient',
    record: entry,
    queuePosition: db.triageQueue.length,
    message: `Token ${tokenId} generated for ${entry.patientName} (${entry.severity}).`
  };
}

function bookAppointment(args = {}) {
  const db = readDb();
  const dept = args.department || 'General Physician';
  const doctorMap = {
    'General Physician': 'Dr. Ananya Sharma',
    'Pediatrician': 'Dr. Vikram Patel',
    'Gynaecologist': 'Dr. Meera Nair',
    'Emergency / General Physician': 'Dr. Karthik Raja'
  };
  const aptId = `APT-${200 + db.appointments.length + 1}`;
  const apt = {
    appointmentId: aptId,
    tokenId: args.token_id || `T-${db.nextTokenNumber - 1}`,
    patientName: args.patient_name || 'Walk-in Patient',
    department: dept,
    doctor: doctorMap[dept] || 'Dr. Ananya Sharma',
    slot: args.preferred_slot || 'Next Available (15 mins)',
    status: 'Confirmed'
  };
  db.appointments.unshift(apt);
  writeDb(db);
  return {
    success: true,
    action: 'book_appointment',
    record: apt,
    message: `Appointment ${aptId} confirmed with ${apt.doctor} at ${apt.slot}.`
  };
}

function checkPharmacyStock(args = {}) {
  const db = readDb();
  const med = findMedicine(db.pharmacy, args.medicine_name);
  if (!med) {
    return {
      success: false,
      action: 'check_pharmacy_stock',
      query: args.medicine_name,
      availableMedicines: db.pharmacy.map((m) => m.name),
      message: `Medicine "${args.medicine_name}" not found in Jan Aushadhi inventory.`
    };
  }
  const lowStock = med.stock <= med.reorderLevel;
  return {
    success: true,
    action: 'check_pharmacy_stock',
    medicine: med,
    lowStockAlert: lowStock,
    message: `${med.name}: ${med.stock} ${med.unit} available in Rack ${med.rack} at ₹${med.priceInr} each.${lowStock ? ' LOW STOCK ALERT!' : ''}`
  };
}

function dispenseOrUpdateStock(args = {}) {
  const db = readDb();
  const med = findMedicine(db.pharmacy, args.medicine_name);
  if (!med) {
    return {
      success: false,
      action: 'dispense_or_update_stock',
      message: `Medicine "${args.medicine_name}" not found.`
    };
  }
  const qty = Math.max(1, Number(args.quantity) || 1);
  if (med.stock < qty) {
    return {
      success: false,
      action: 'dispense_or_update_stock',
      medicine: med,
      message: `Insufficient stock for ${med.name}. Only ${med.stock} ${med.unit} remaining.`
    };
  }
  med.stock -= qty;
  const lowStockAlert = med.stock <= med.reorderLevel;
  const txn = {
    id: `TXN-${900 + db.dispenseLog.length + 1}`,
    medicineName: med.name,
    quantity: qty,
    patientName: args.patient_name || 'Walk-in Patient',
    totalInr: qty * med.priceInr,
    timestamp: new Date().toISOString(),
    lowStockAlert
  };
  db.dispenseLog.unshift(txn);
  writeDb(db);
  return {
    success: true,
    action: 'dispense_or_update_stock',
    transaction: txn,
    remainingStock: med.stock,
    lowStockAlert,
    message: `Dispensed ${qty} x ${med.name} (₹${txn.totalInr}) to ${txn.patientName}. Remaining stock: ${med.stock}.`
  };
}

function saveVoiceAdvisory(args = {}) {
  const db = readDb();
  const note = {
    id: `NOTE-${db.voiceNotes.length + 1}`,
    patientName: args.patient_name || 'Patient',
    language: args.language || 'Hinglish',
    summary: args.summary || '',
    timestamp: new Date().toISOString()
  };
  db.voiceNotes.unshift(note);
  writeDb(db);
  return {
    success: true,
    action: 'save_voice_advisory',
    note
  };
}

module.exports = {
  readDb,
  resetDb,
  triagePatient,
  bookAppointment,
  checkPharmacyStock,
  dispenseOrUpdateStock,
  saveVoiceAdvisory
};
