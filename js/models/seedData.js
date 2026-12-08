import {
  CleaningResult,
  PaymentStatus,
  PinStatus,
  ReservationStatus,
  Role,
  RoomState,
} from "../core/constants.js";

function dateOffset(days) {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

function timestampOffset(days, hour = 12) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString();
}

export function createSeedData() {
  const arrival = dateOffset(0);
  const departure = dateOffset(2);
  const pendingArrival = dateOffset(7);
  const pendingDeparture = dateOffset(9);
  const receptionArrival = dateOffset(11);
  const receptionDeparture = dateOffset(13);
  const occupiedArrival = dateOffset(-1);
  const occupiedDeparture = dateOffset(1);

  const rooms = [
    { id: "room-101", cislo: 101, kapacita: 2, cenaZaNoc: 1800, stav: RoomState.REZERVOVANY, popis: "Dvoulůžkový pokoj s výhledem na jezero" },
    { id: "room-102", cislo: 102, kapacita: 3, cenaZaNoc: 1900, stav: RoomState.REZERVOVANY, popis: "Třílůžkový pokoj v přízemí" },
    { id: "room-103", cislo: 103, kapacita: 3, cenaZaNoc: 2200, stav: RoomState.OBSAZENY, popis: "Třílůžkový pokoj s balkonem" },
    { id: "room-104", cislo: 104, kapacita: 4, cenaZaNoc: 2800, stav: RoomState.UKLID, popis: "Rodinný pokoj po odjezdu hostů" },
    { id: "room-105", cislo: 105, kapacita: 1, cenaZaNoc: 1400, stav: RoomState.UDRZBA, popis: "Jednolůžkový pokoj – závada na topení" },
    { id: "room-106", cislo: 106, kapacita: 2, cenaZaNoc: 1600, stav: RoomState.VOLNY, popis: "Dvoulůžkový pokoj v zahradním křídle" },
  ];

  const guests = [
    { id: "guest-jan", jmeno: "Jan", prijmeni: "Novák", email: "jan.novak@example.cz", telefon: "+420 601 111 101" },
    { id: "guest-tereza", jmeno: "Tereza", prijmeni: "Dvořáková", email: "tereza.dvorakova@example.cz", telefon: "+420 602 222 102" },
    { id: "guest-petr", jmeno: "Petr", prijmeni: "Svoboda", email: "petr.svoboda@example.cz", telefon: "+420 603 333 103" },
  ];

  const employees = [
    { id: "employee-klara", jmeno: "Klára", prijmeni: "Veselá", role: Role.RECEPCNI, aktivni: true, email: "klara.vesela@hotel.example.cz" },
    { id: "employee-marie", jmeno: "Marie", prijmeni: "Horáková", role: Role.UKLIZECKA, aktivni: true, email: "marie.horakova@hotel.example.cz" },
  ];

  const reservations = [
    {
      id: "reservation-pending",
      hostId: "guest-jan",
      pokojId: "room-101",
      datumPrijezdu: pendingArrival,
      datumOdjezdu: pendingDeparture,
      pocetOsob: 2,
      castkaCelkem: 3600,
      stav: ReservationStatus.CEKA_NA_PLATBU,
      onlineCheckInDokoncen: false,
      zalozniKartaVydana: false,
      vytvoreno: timestampOffset(-1),
    },
    {
      id: "reservation-reception",
      hostId: "guest-tereza",
      pokojId: "room-101",
      datumPrijezdu: receptionArrival,
      datumOdjezdu: receptionDeparture,
      pocetOsob: 2,
      castkaCelkem: 3600,
      stav: ReservationStatus.POTVRZENA,
      onlineCheckInDokoncen: false,
      zalozniKartaVydana: false,
      vytvoreno: timestampOffset(-3),
    },
    {
      id: "reservation-online",
      hostId: "guest-petr",
      pokojId: "room-102",
      datumPrijezdu: arrival,
      datumOdjezdu: departure,
      pocetOsob: 2,
      castkaCelkem: 3800,
      stav: ReservationStatus.POTVRZENA,
      onlineCheckInDokoncen: true,
      zalozniKartaVydana: false,
      vytvoreno: timestampOffset(-5),
    },
    {
      id: "reservation-occupied",
      hostId: "guest-jan",
      pokojId: "room-103",
      datumPrijezdu: occupiedArrival,
      datumOdjezdu: occupiedDeparture,
      pocetOsob: 3,
      castkaCelkem: 5600,
      stav: ReservationStatus.PROBIHAJICI,
      onlineCheckInDokoncen: true,
      zalozniKartaVydana: false,
      vytvoreno: timestampOffset(-8),
    },
  ];

  const payments = [
    { id: "payment-pending", rezervaceId: "reservation-pending", castka: 3600, stav: PaymentStatus.CEKAJICI, transakceId: null, vytvoreno: timestampOffset(-1) },
    { id: "payment-reception", rezervaceId: "reservation-reception", castka: 3600, stav: PaymentStatus.ZAPLACENA, transakceId: "TX-DEMO-1002", vytvoreno: timestampOffset(-3) },
    { id: "payment-online", rezervaceId: "reservation-online", castka: 3800, stav: PaymentStatus.ZAPLACENA, transakceId: "TX-DEMO-1003", vytvoreno: timestampOffset(-5) },
    { id: "payment-occupied", rezervaceId: "reservation-occupied", castka: 5600, stav: PaymentStatus.ZAPLACENA, transakceId: "TX-DEMO-1004", vytvoreno: timestampOffset(-8) },
  ];

  const pins = [
    {
      id: "pin-online",
      rezervaceId: "reservation-online",
      pokojId: "room-102",
      pinKod: "481726",
      stav: PinStatus.AKTIVNI,
      platnostOd: `${arrival}T00:00:00.000Z`,
      platnostDo: `${departure}T23:59:59.999Z`,
      vytvoreno: timestampOffset(-1),
    },
    {
      id: "pin-occupied",
      rezervaceId: "reservation-occupied",
      pokojId: "room-103",
      pinKod: "295184",
      stav: PinStatus.POUZITY,
      platnostOd: `${occupiedArrival}T00:00:00.000Z`,
      platnostDo: `${occupiedDeparture}T23:59:59.999Z`,
      vytvoreno: timestampOffset(-2),
    },
  ];

  const cleanings = [
    {
      id: "cleaning-waiting",
      pokojId: "room-104",
      rezervaceId: null,
      uklizeckaId: null,
      vysledek: CleaningResult.CEKA,
      poznamka: "",
      vytvoreno: timestampOffset(0),
    },
    {
      id: "cleaning-defect",
      pokojId: "room-105",
      rezervaceId: null,
      uklizeckaId: "employee-marie",
      vysledek: CleaningResult.ZAVADA,
      poznamka: "Nefunkční topení, pokoj předán údržbě.",
      vytvoreno: timestampOffset(-1),
    },
  ];

  const invoices = [
    {
      id: "invoice-demo",
      rezervaceId: "reservation-occupied",
      cislo: `FA-${new Date().getFullYear()}-0001`,
      castka: 5600,
      vystaveno: timestampOffset(-1),
      stav: "VYSTAVENA",
    },
  ];

  const auditLog = [
    { id: "audit-demo-1", bpmnTask: "Task_Host_Rezervovat", popis: "Vytvořena ukázková rezervace čekající na platbu.", rezervaceId: "reservation-pending", pokojId: "room-101", timestamp: timestampOffset(-1) },
    { id: "audit-demo-2", bpmnTask: "Task_IS_Potvrdit", popis: "Platba potvrzena; rezervace je potvrzená.", rezervaceId: "reservation-online", pokojId: "room-102", timestamp: timestampOffset(-5) },
    { id: "audit-demo-3", bpmnTask: "Task_IS_PIN", popis: "Dokončen online check-in a vydán aktivní PIN.", rezervaceId: "reservation-online", pokojId: "room-102", timestamp: timestampOffset(-1) },
    { id: "audit-demo-4", bpmnTask: "Task_Ukl_Potvrdit", popis: "Zaznamenána závada při úklidu pokoje.", rezervaceId: null, pokojId: "room-105", timestamp: timestampOffset(-1) },
  ];

  return {
    rooms,
    guests,
    employees,
    reservations,
    payments,
    pins,
    cleanings,
    invoices,
    auditLog,
    simulationFlags: { lockOutage: false, networkOutage: false },
    sentEmails: [],
  };
}
