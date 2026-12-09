import { PaymentStatus, PinStatus } from "../core/constants.js";
import { generateId, getStore, saveStore } from "../core/store.js";

export function processPayment({ rezervaceId, castka, shouldSucceed }) {
  if (!rezervaceId || !Number.isFinite(castka) || castka <= 0) {
    throw new TypeError("Platba vyžaduje ID rezervace a kladnou částku.");
  }
  if (typeof shouldSucceed !== "boolean") {
    throw new TypeError("Výsledek simulované platby musí být true nebo false.");
  }
  return {
    id: generateId("payment"),
    rezervaceId,
    castka,
    stav: shouldSucceed ? PaymentStatus.ZAPLACENA : PaymentStatus.ZAMITNUTA,
    transakceId: generateId("tx"),
    vytvoreno: new Date().toISOString(),
  };
}

export function processRefund({ rezervaceId, castka }) {
  if (!rezervaceId || !Number.isFinite(castka) || castka <= 0) {
    throw new TypeError("Vrácení platby vyžaduje ID rezervace a kladnou částku.");
  }
  return {
    id: generateId("payment"),
    rezervaceId,
    castka,
    stav: PaymentStatus.VRACENA,
    transakceId: generateId("refund"),
    vytvoreno: new Date().toISOString(),
  };
}

export function generatePinCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export function verifySmartLockEntry({ pinKod, pokojId, currentDate = new Date() }) {
  const store = getStore();
  if (store.simulationFlags.lockOutage) {
    return { accepted: false, reason: "Chytrý zámek je mimo provoz." };
  }
  const instant = new Date(currentDate);
  if (Number.isNaN(instant.getTime())) {
    throw new TypeError("Datum ověření PINu není platné.");
  }
  const pin = store.pins.find((candidate) =>
    candidate.pinKod === String(pinKod) &&
    candidate.pokojId === pokojId &&
    candidate.stav === PinStatus.AKTIVNI
  );
  if (!pin) return { accepted: false, reason: "PIN není aktivní pro tento pokoj." };
  if (instant < new Date(pin.platnostOd) || instant > new Date(pin.platnostDo)) {
    return { accepted: false, reason: "Platnost PINu ještě nezačala nebo již skončila." };
  }
  return { accepted: true, pin };
}

export function sendEmail({ to, subject, body, type }) {
  if (!to || !subject || typeof body !== "string" || !type) {
    throw new TypeError("E-mail vyžaduje příjemce, předmět, text a typ.");
  }
  const store = getStore();
  const email = {
    id: generateId("email"),
    to,
    subject,
    body,
    type,
    odeslano: new Date().toISOString(),
  };
  store.sentEmails.push(email);
  saveStore(store);
  return email;
}

export function createInvoiceNumber() {
  const year = new Date().getFullYear();
  const count = getStore().invoices.length + 1;
  return `FA-${year}-${String(count).padStart(4, "0")}`;
}
