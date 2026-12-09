import {
  ACTIVE_RESERVATION_STATUSES,
  BpmnId,
  CleaningResult,
  PaymentStatus,
  PinStatus,
  ReservationStatus,
  Role,
  RoomState,
  RESERVATION_TRANSITIONS,
} from "./constants.js";
import { formatDateCs } from "./dateFormat.js";
import {
  addAuditLog,
  generateId,
  getAvailableRooms,
  getStore,
  saveStore,
} from "./store.js";
import {
  createInvoiceNumber,
  generatePinCode,
  processRefund,
  processPayment,
  sendEmail,
  verifySmartLockEntry,
} from "../services/mockExternalServices.js";

function requireReservation(reservationId) {
  const reservation = getStore().reservations.find((item) => item.id === reservationId);
  if (!reservation) throw new Error(`Rezervace ${reservationId} nebyla nalezena.`);
  return reservation;
}

function requireRoom(roomId) {
  const room = getStore().rooms.find((item) => item.id === roomId);
  if (!room) throw new Error(`Pokoj ${roomId} nebyl nalezen.`);
  return room;
}

function requireEmployee(employeeId, role) {
  const employee = getStore().employees.find((item) => item.id === employeeId);
  if (!employee || !employee.aktivni || (role && employee.role !== role)) {
    throw new Error("Zaměstnanec neexistuje, není aktivní nebo nemá požadovanou roli.");
  }
  return employee;
}

function transitionReservation(reservation, nextStatus) {
  if (!reservation.stav && nextStatus === ReservationStatus.CEKA_NA_PLATBU) {
    reservation.stav = nextStatus;
    return;
  }
  const allowed = RESERVATION_TRANSITIONS[reservation.stav] ?? [];
  if (!allowed.includes(nextStatus)) {
    throw new Error(`Nepovolený přechod rezervace: ${reservation.stav} → ${nextStatus}.`);
  }
  reservation.stav = nextStatus;
}

function setRoomState(room, nextState, {
  cleanedWithoutDefect = false,
  noShow = false,
  reservationCancelledBeforeUse = false,
} = {}) {
  if (nextState === RoomState.VOLNY &&
      !cleanedWithoutDefect && !noShow && !reservationCancelledBeforeUse) {
    throw new Error("Pokoj lze uvolnit pouze po úklidu bez závad.");
  }
  room.stav = nextState;
}

function releaseRoomAfterCancellation(reservation, room = requireRoom(reservation.pokojId)) {
  const store = getStore();
  const hasOtherActiveReservation = store.reservations.some((item) =>
    item.pokojId === room.id && ACTIVE_RESERVATION_STATUSES.includes(item.stav)
  );
  if (room.stav === RoomState.REZERVOVANY && !hasOtherActiveReservation) {
    setRoomState(room, RoomState.VOLNY, { reservationCancelledBeforeUse: true });
  }
}

function nightsBetween(arrival, departure) {
  return Math.round((new Date(departure) - new Date(arrival)) / 86400000);
}

function findGuest(guestId) {
  return getStore().guests.find((guest) => guest.id === guestId);
}

function createActivePin(reservation) {
  const store = getStore();
  const existing = store.pins.find((pin) =>
    pin.rezervaceId === reservation.id && pin.stav === PinStatus.AKTIVNI
  );
  if (existing) throw new Error("Rezervace již má aktivní PIN.");
  const pin = {
    id: generateId("pin"),
    rezervaceId: reservation.id,
    pokojId: reservation.pokojId,
    pinKod: generatePinCode(),
    stav: PinStatus.AKTIVNI,
    platnostOd: `${reservation.datumPrijezdu}T00:00:00`,
    platnostDo: `${reservation.datumOdjezdu}T23:59:59.999`,
    vytvoreno: new Date().toISOString(),
  };
  store.pins.push(pin);
  const guest = findGuest(reservation.hostId);
  if (guest?.email) {
    sendEmail({
      to: guest.email,
      subject: `PIN k pokoji ${requireRoom(reservation.pokojId).cislo}`,
      body: `Váš vstupní PIN je ${pin.pinKod}. Platí od ${formatDateCs(reservation.datumPrijezdu)} do ${formatDateCs(reservation.datumOdjezdu)}.`,
      type: "PIN",
    });
  }
  return pin;
}

/**
 * Vytvoří rezervaci (FR-01, AC-01; BPMN Task_Host_Rezervovat).
 */
export function createReservation({ hostId, pokojId, datumPrijezdu, datumOdjezdu, hostData }) {
  const store = getStore();
  const availableRoom = getAvailableRooms(datumPrijezdu, datumOdjezdu)
    .find((room) => room.id === pokojId);
  if (!availableRoom) throw new Error("Pokoj není ve zvoleném termínu dostupný.");

  const guestCount = hostData?.pocetOsob ?? 1;
  if (!Number.isInteger(guestCount) || guestCount < 1 || guestCount > availableRoom.kapacita) {
    throw new RangeError("Počet hostů musí být kladný a nesmí překročit kapacitu pokoje.");
  }
  let guest = hostId ? findGuest(hostId) : null;
  if (hostId && !guest) throw new Error(`Host ${hostId} nebyl nalezen.`);
  if (!guest && hostData) {
    if (!hostData.jmeno || !hostData.prijmeni || !hostData.email) {
      throw new TypeError("Nový host musí mít jméno, příjmení a e-mail.");
    }
    guest = { id: generateId("guest"), ...hostData };
    store.guests.push(guest);
  }
  if (!guest) throw new Error("Rezervace vyžaduje existujícího hosta nebo údaje nového hosta.");

  const reservation = {
    id: generateId("reservation"),
    hostId: guest.id,
    pokojId,
    datumPrijezdu,
    datumOdjezdu,
    pocetOsob: guestCount,
    castkaCelkem: nightsBetween(datumPrijezdu, datumOdjezdu) * availableRoom.cenaZaNoc,
    stav: null,
    onlineCheckInDokoncen: false,
    zalozniKartaVydana: false,
    vytvoreno: new Date().toISOString(),
  };
  transitionReservation(reservation, ReservationStatus.CEKA_NA_PLATBU);
  store.reservations.push(reservation);
  store.payments.push({
    id: generateId("payment"),
    rezervaceId: reservation.id,
    castka: reservation.castkaCelkem,
    stav: PaymentStatus.CEKAJICI,
    transakceId: null,
    vytvoreno: new Date().toISOString(),
  });
  if (availableRoom.stav === RoomState.VOLNY) availableRoom.stav = RoomState.REZERVOVANY;
  addAuditLog(BpmnId.HOST_REZERVOVAT, "Host vytvořil novou rezervaci.", {
    rezervaceId: reservation.id,
    pokojId,
  });
  saveStore(store);
  return reservation;
}

/**
 * Zpracuje platbu a při úspěchu potvrdí rezervaci (FR-02, FR-03, AC-02; BPMN Task_Host_Zaplatit, Task_IS_Potvrdit).
 */
export function payReservation({ rezervaceId, shouldSucceed }) {
  if (typeof shouldSucceed !== "boolean") {
    throw new TypeError("Výsledek simulované platby musí být true nebo false.");
  }
  const store = getStore();
  const reservation = requireReservation(rezervaceId);
  if (reservation.stav !== ReservationStatus.CEKA_NA_PLATBU) {
    throw new Error("Zaplatit lze pouze rezervaci čekající na platbu.");
  }
  const payment = processPayment({
    rezervaceId,
    castka: reservation.castkaCelkem,
    shouldSucceed,
  });
  const pendingPayment = store.payments.find((item) =>
    item.rezervaceId === rezervaceId && item.stav === PaymentStatus.CEKAJICI
  );
  if (pendingPayment) Object.assign(pendingPayment, payment);
  else store.payments.push(payment);
  addAuditLog(BpmnId.HOST_ZAPLATIT, payment.stav === PaymentStatus.ZAPLACENA
    ? "Platební brána platbu přijala."
    : "Platební brána platbu zamítla.", { rezervaceId, pokojId: reservation.pokojId });
  if (payment.stav === PaymentStatus.ZAPLACENA) {
    transitionReservation(reservation, ReservationStatus.POTVRZENA);
    addAuditLog(BpmnId.IS_POTVRDIT, "Rezervace potvrzena po úspěšné platbě.", {
      rezervaceId,
      pokojId: reservation.pokojId,
    });
  }
  saveStore(store);
  return payment;
}

/**
 * Zruší neuhrazenou rezervaci (FR-04, AC-03; BPMN Task_IS_Zrusit).
 */
export function cancelUnpaidReservation(rezervaceId) {
  const reservation = requireReservation(rezervaceId);
  transitionReservation(reservation, ReservationStatus.ZRUSENA);
  releaseRoomAfterCancellation(reservation);
  addAuditLog(BpmnId.IS_ZRUSIT, "Neuhrazená rezervace byla zrušena.", {
    rezervaceId,
    pokojId: reservation.pokojId,
  });
  saveStore();
  return reservation;
}

/**
 * Recepční zruší čekající nebo potvrzenou rezervaci před příjezdem; potvrzenou plně refunduje a deaktivuje PIN (FR-04; BPMN Task_IS_Zrusit).
 */
export function cancelReservationByReception(rezervaceId, employeeId) {
  const store = getStore();
  const reservation = requireReservation(rezervaceId);
  requireEmployee(employeeId, Role.RECEPCNI);
  const isPending = reservation.stav === ReservationStatus.CEKA_NA_PLATBU;
  const isConfirmed = reservation.stav === ReservationStatus.POTVRZENA;
  if (!isPending && !isConfirmed) {
    throw new Error("Recepce může zrušit pouze rezervaci čekající na platbu nebo potvrzenou rezervaci před příjezdem.");
  }
  if (isConfirmed && new Date() >= new Date(`${reservation.datumPrijezdu}T00:00:00`)) {
    throw new Error("Potvrzenou rezervaci lze stornovat pouze před datem příjezdu.");
  }

  const guest = findGuest(reservation.hostId);
  if (!guest?.email) {
    throw new Error("Storno nelze dokončit: host nemá e-mailovou adresu pro potvrzení.");
  }
  const room = requireRoom(reservation.pokojId);
  let refund = null;
  if (isConfirmed) {
    const successfulPayments = store.payments.filter((payment) =>
      payment.rezervaceId === rezervaceId && payment.stav === PaymentStatus.ZAPLACENA
    );
    if (successfulPayments.length !== 1 ||
        successfulPayments[0].castka !== reservation.castkaCelkem) {
      throw new Error("Storno nelze dokončit: nelze ověřit jednu plnou zaplacenou částku.");
    }
    refund = processRefund({
      rezervaceId,
      castka: successfulPayments[0].castka,
    });
  }

  transitionReservation(reservation, ReservationStatus.ZRUSENA);
  if (refund) store.payments.push(refund);

  const deactivatedPins = store.pins.filter((pin) =>
    pin.rezervaceId === rezervaceId && pin.stav === PinStatus.AKTIVNI
  );
  for (const pin of deactivatedPins) pin.stav = PinStatus.DEAKTIVOVANY;
  if (deactivatedPins.length) {
    addAuditLog(BpmnId.IS_DEAKTIVOVAT, "Při stornu rezervace byly deaktivovány aktivní PINy.", {
      rezervaceId,
      pokojId: reservation.pokojId,
    });
  }
  releaseRoomAfterCancellation(reservation, room);
  addAuditLog(BpmnId.IS_ZRUSIT, isConfirmed
    ? "Recepční zrušila potvrzenou rezervaci a byla vrácena plná platba."
    : "Recepční zrušila rezervaci čekající na platbu.", {
    rezervaceId,
    pokojId: reservation.pokojId,
  });

  const refundAmount = refund
    ? new Intl.NumberFormat("cs-CZ", { maximumFractionDigits: 0 }).format(refund.castka)
    : "";
  sendEmail({
    to: guest.email,
    subject: refund
      ? `Storno rezervace ${rezervaceId} a vrácení platby`
      : `Storno rezervace ${rezervaceId}`,
    body: refund
      ? `Rezervace ${rezervaceId} byla zrušena. Plná částka ${refundAmount} Kč byla vrácena; ID refundace: ${refund.transakceId}.`
      : `Rezervace ${rezervaceId} čekající na platbu byla zrušena recepcí.`,
    type: "STORNO_REZERVACE",
  });
  return { reservation, refund };
}

/**
 * Dokončí online check-in a vydá PIN (FR-05, FR-07, AC-04; BPMN GW_Triaz, Task_IS_PIN).
 */
export function completeOnlineCheckIn(rezervaceId) {
  const reservation = requireReservation(rezervaceId);
  if (reservation.stav !== ReservationStatus.POTVRZENA) {
    throw new Error("Online check-in lze provést pouze u potvrzené rezervace.");
  }
  if (reservation.onlineCheckInDokoncen) throw new Error("Online check-in již byl dokončen.");
  const pin = createActivePin(reservation);
  addAuditLog(BpmnId.GW_TRIAZ, "Host zvolil online check-in.", {
    rezervaceId,
    pokojId: reservation.pokojId,
  });
  reservation.onlineCheckInDokoncen = true;
  addAuditLog(BpmnId.IS_PIN, "Pro rezervaci byl vygenerován aktivní PIN.", {
    rezervaceId,
    pokojId: reservation.pokojId,
  });
  saveStore();
  return pin;
}

/**
 * Odbaví hosta na recepci a vydá PIN (FR-06, AC-04; BPMN GW_Triaz, Task_Rec_Odbavit, Task_IS_PIN).
 */
export function receptionCheckIn(rezervaceId, employeeId) {
  const reservation = requireReservation(rezervaceId);
  requireEmployee(employeeId, Role.RECEPCNI);
  if (reservation.stav !== ReservationStatus.POTVRZENA) {
    throw new Error("Na recepci lze odbavit pouze potvrzenou rezervaci.");
  }
  const pin = createActivePin(reservation);
  addAuditLog(BpmnId.GW_TRIAZ, "Host zvolil odbavení na recepci.", {
    rezervaceId,
    pokojId: reservation.pokojId,
  });
  addAuditLog(BpmnId.REC_ODBAVIT, "Recepční odbavila hosta.", {
    rezervaceId,
    pokojId: reservation.pokojId,
  });
  addAuditLog(BpmnId.IS_PIN, "Pro rezervaci byl vygenerován aktivní PIN.", {
    rezervaceId,
    pokojId: reservation.pokojId,
  });
  saveStore();
  return pin;
}

/**
 * Umožní nouzové odbavení při výpadku zámku nebo sítě (NFR-06, AC-04; BPMN Task_Rec_Odbavit).
 */
export function issueBackupCard(rezervaceId, employeeId) {
  const store = getStore();
  const reservation = requireReservation(rezervaceId);
  requireEmployee(employeeId, Role.RECEPCNI);
  if (!store.simulationFlags.lockOutage && !store.simulationFlags.networkOutage) {
    throw new Error("Nouzovou kartu lze vydat pouze při výpadku zámku nebo sítě.");
  }
  if (reservation.stav !== ReservationStatus.POTVRZENA) {
    throw new Error("Nouzově odbavit lze pouze potvrzenou rezervaci.");
  }
  const room = requireRoom(reservation.pokojId);
  transitionReservation(reservation, ReservationStatus.PROBIHAJICI);
  reservation.zalozniKartaVydana = true;
  room.stav = RoomState.OBSAZENY;
  addAuditLog(BpmnId.REC_ODBAVIT, "Při výpadku byla hostovi vydána záložní karta.", {
    rezervaceId,
    pokojId: reservation.pokojId,
  });
  saveStore(store);
  return reservation;
}

/**
 * Ověří PIN a vpustí hosta do pokoje (FR-08, AC-05; BPMN Catch_Vstup).
 */
export function enterRoomWithPin({ rezervaceId, pinKod }) {
  const store = getStore();
  const reservation = requireReservation(rezervaceId);
  const result = verifySmartLockEntry({
    pinKod,
    pokojId: reservation.pokojId,
    currentDate: new Date(),
  });
  if (!result.accepted || result.pin.rezervaceId !== rezervaceId) {
    throw new Error(result.reason ?? "PIN nepatří k této rezervaci.");
  }
  if (reservation.stav !== ReservationStatus.POTVRZENA) {
    throw new Error("PIN lze použít pouze u potvrzené rezervace.");
  }
  transitionReservation(reservation, ReservationStatus.PROBIHAJICI);
  result.pin.stav = PinStatus.POUZITY;
  requireRoom(reservation.pokojId).stav = RoomState.OBSAZENY;
  addAuditLog(BpmnId.VSTUP, "Host vstoupil do pokoje pomocí PINu.", {
    rezervaceId,
    pokojId: reservation.pokojId,
  });
  saveStore(store);
  return reservation;
}

/**
 * Zpracuje časovač nedostavení se a deaktivuje PIN (FR-08, FR-09, AC-06; BPMN Catch_Timer_Noshow, Task_IS_Noshow).
 */
export function triggerNoShow(rezervaceId) {
  const reservation = requireReservation(rezervaceId);
  if (reservation.stav !== ReservationStatus.POTVRZENA) {
    throw new Error("Nedostavení lze zpracovat pouze u potvrzené rezervace.");
  }
  if (new Date() < new Date(`${reservation.datumPrijezdu}T00:00:00`)) {
    throw new Error("Časovač nedostavení se ještě nemohl spustit.");
  }
  const store = getStore();
  transitionReservation(reservation, ReservationStatus.PROPADLA);
  for (const pin of store.pins) {
    if (pin.rezervaceId === rezervaceId && pin.stav === PinStatus.AKTIVNI) {
      pin.stav = PinStatus.DEAKTIVOVANY;
    }
  }
  setRoomState(requireRoom(reservation.pokojId), RoomState.VOLNY, { noShow: true });
  addAuditLog(BpmnId.TIMER_NOSHOW, "Uplynula lhůta pro příjezd hosta.", {
    rezervaceId,
    pokojId: reservation.pokojId,
  });
  addAuditLog(BpmnId.IS_NOSHOW, "Rezervace označena jako propadlá, PIN deaktivován.", {
    rezervaceId,
    pokojId: reservation.pokojId,
  });
  saveStore(store);
  return reservation;
}

/**
 * Provede check-out, deaktivaci PINu, fakturaci a založení úklidu (FR-10, FR-11, FR-16, AC-07, AC-11; BPMN Task_Host_Checkout/Catch_Timer_Checkout, GW_AND_Split).
 */
export function executeCheckout(rezervaceId, triggeredByTimer = false) {
  const store = getStore();
  const reservation = requireReservation(rezervaceId);
  if (reservation.stav !== ReservationStatus.PROBIHAJICI) {
    throw new Error("Check-out lze provést pouze u probíhající rezervace.");
  }
  const room = requireRoom(reservation.pokojId);
  transitionReservation(reservation, ReservationStatus.UKONCENA);
  addAuditLog(triggeredByTimer ? BpmnId.TIMER_CHECKOUT : BpmnId.HOST_CHECKOUT,
    triggeredByTimer ? "Check-out spustil časovač." : "Host zahájil check-out.",
    { rezervaceId, pokojId: reservation.pokojId });
  addAuditLog(BpmnId.AND_SPLIT, "Spuštěny tři paralelní větve check-outu.", {
    rezervaceId,
    pokojId: reservation.pokojId,
  });

  for (const pin of store.pins) {
    if (pin.rezervaceId === rezervaceId && pin.stav !== PinStatus.DEAKTIVOVANY) {
      pin.stav = PinStatus.DEAKTIVOVANY;
    }
  }
  addAuditLog(BpmnId.IS_DEAKTIVOVAT, "Všechny aktivní PINy rezervace byly deaktivovány.", {
    rezervaceId,
    pokojId: reservation.pokojId,
  });

  const invoice = {
    id: generateId("invoice"),
    rezervaceId,
    cislo: createInvoiceNumber(),
    castka: reservation.castkaCelkem,
    vystaveno: new Date().toISOString(),
    stav: "VYSTAVENA",
  };
  store.invoices.push(invoice);
  addAuditLog(BpmnId.IS_FAKTURA, `Vystavena faktura ${invoice.cislo}.`, {
    rezervaceId,
    pokojId: reservation.pokojId,
  });
  const guest = findGuest(reservation.hostId);
  if (guest?.email) {
    sendEmail({
      to: guest.email,
      subject: `Faktura ${invoice.cislo}`,
      body: `Faktura ${invoice.cislo} na částku ${invoice.castka} Kč je vystavena.`,
      type: "FAKTURA",
    });
  }

  const cleaning = {
    id: generateId("cleaning"),
    pokojId: reservation.pokojId,
    rezervaceId,
    uklizeckaId: null,
    vysledek: CleaningResult.CEKA,
    poznamka: "",
    vytvoreno: new Date().toISOString(),
  };
  store.cleanings.push(cleaning);
  room.stav = RoomState.UKLID;
  addAuditLog(BpmnId.UKL_UKLIDIT, "Pokoj byl předán do úklidu po check-outu.", {
    rezervaceId,
    pokojId: reservation.pokojId,
  });
  saveStore(store);
  return { reservation, invoice, cleaning };
}

/**
 * Uzavře úklid a podle závady uvolní pokoj nebo jej předá do údržby (FR-14, FR-15, AC-09, AC-10, UC-04; BPMN Task_Ukl_Potvrdit, GW_Zavada, Task_IS_Uvolnit, Task_IS_Zavada).
 */
export function completeCleaning({ uklidId, uklizeckaId, bezZavad, poznamka = "" }) {
  const store = getStore();
  if (typeof bezZavad !== "boolean") {
    throw new TypeError("Výsledek úklidu musí jednoznačně uvést, zda byl bez závad.");
  }
  if (store.simulationFlags.networkOutage) {
    throw new Error("Úklid nelze uložit: síť je mimo provoz. Zkuste to znovu po obnovení připojení.");
  }
  const employee = requireEmployee(uklizeckaId, Role.UKLIZECKA);
  const cleaning = store.cleanings.find((item) => item.id === uklidId);
  if (!cleaning) throw new Error(`Záznam úklidu ${uklidId} nebyl nalezen.`);
  if (cleaning.vysledek !== CleaningResult.CEKA) {
    throw new Error("Dokončit lze pouze úklid čekající na zpracování.");
  }
  const room = requireRoom(cleaning.pokojId);
  if (room.stav !== RoomState.UKLID) {
    throw new Error("Pokoj není ve stavu úklidu.");
  }
  cleaning.uklizeckaId = employee.id;
  cleaning.vysledek = bezZavad ? CleaningResult.BEZ_ZAVAD : CleaningResult.ZAVADA;
  cleaning.poznamka = poznamka;
  addAuditLog(BpmnId.UKL_POTVRDIT, "Uklízečka potvrdila dokončení úklidu.", {
    rezervaceId: cleaning.rezervaceId,
    pokojId: cleaning.pokojId,
  });
  addAuditLog(BpmnId.GW_ZAVADA, bezZavad
    ? "Při úklidu nebyla zjištěna závada."
    : "Při úklidu byla zjištěna závada.", {
    rezervaceId: cleaning.rezervaceId,
    pokojId: cleaning.pokojId,
  });
  if (bezZavad) {
    setRoomState(room, RoomState.VOLNY, { cleanedWithoutDefect: true });
    addAuditLog(BpmnId.IS_UVOLNIT, "Pokoj po úklidu uvolněn.", {
      rezervaceId: cleaning.rezervaceId,
      pokojId: cleaning.pokojId,
    });
  } else {
    room.stav = RoomState.UDRZBA;
    addAuditLog(BpmnId.IS_ZAVADA, "Pokoj se závadou předán do údržby.", {
      rezervaceId: cleaning.rezervaceId,
      pokojId: cleaning.pokojId,
    });
  }
  saveStore(store);
  return cleaning;
}

/**
 * Nahlásí recepci, že host je stále na pokoji (UC-03; BPMN Catch_Checkout, Task_Ukl_Uklidit).
 */
export function reportGuestStillInRoom({ uklidId, uklizeckaId }) {
  const store = getStore();
  requireEmployee(uklizeckaId, Role.UKLIZECKA);
  const cleaning = store.cleanings.find((item) => item.id === uklidId);
  if (!cleaning) throw new Error(`Záznam úklidu ${uklidId} nebyl nalezen.`);
  if (cleaning.vysledek !== CleaningResult.CEKA) {
    throw new Error("Výjimku lze nahlásit pouze u čekajícího úklidu.");
  }
  if (cleaning.vyjimka === "HOST_V_POKOJI") {
    throw new Error("Přítomnost hosta již byla recepci nahlášena.");
  }
  cleaning.vyjimka = "HOST_V_POKOJI";
  cleaning.nahlasenoRecepci = new Date().toISOString();
  addAuditLog(BpmnId.CHECKOUT, "Uklízečka nahlásila recepci, že host je stále na pokoji.", {
    rezervaceId: cleaning.rezervaceId,
    pokojId: cleaning.pokojId,
  });
  saveStore(store);
  return cleaning;
}

/**
 * Předá pokoj z údržby do úklidu; jde o doplňkový tok mimo základní TO-BE (BPMN MIMO_TO_BE).
 */
export function finishMaintenance(pokojId, employeeId) {
  const store = getStore();
  const room = requireRoom(pokojId);
  requireEmployee(employeeId);
  if (room.stav !== RoomState.UDRZBA) {
    throw new Error("Dokončit údržbu lze pouze u pokoje ve stavu údržby.");
  }
  room.stav = RoomState.UKLID;
  const cleaning = {
    id: generateId("cleaning"),
    pokojId,
    rezervaceId: null,
    uklizeckaId: null,
    vysledek: CleaningResult.CEKA,
    poznamka: "Pokoj předán k úklidu po údržbě.",
    vytvoreno: new Date().toISOString(),
  };
  store.cleanings.push(cleaning);
  addAuditLog(BpmnId.MIMO_TO_BE, "MIMO TO-BE: údržba dokončena, pokoj předán do úklidu.", {
    pokojId,
  });
  saveStore(store);
  return cleaning;
}
