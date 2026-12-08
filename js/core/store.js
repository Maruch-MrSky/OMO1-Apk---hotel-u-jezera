import { createSeedData } from "../models/seedData.js";
import {
  ACTIVE_RESERVATION_STATUSES,
  RoomState,
} from "./constants.js";

export const STORAGE_KEY = "maly_hotel_jezera_db_v1";

let state = loadState();
let idCounter = 0;
const listeners = new Set();

function loadState() {
  if (typeof localStorage === "undefined") return createSeedData();
  const serialized = localStorage.getItem(STORAGE_KEY);
  if (serialized === null) {
    const seed = createSeedData();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
    return seed;
  }
  try {
    return JSON.parse(serialized);
  } catch (error) {
    throw new Error(`Data hotelu v localStorage nelze načíst: ${error.message}`);
  }
}

function notify() {
  for (const listener of listeners) listener(state);
}

export function getStore() {
  return state;
}

export function saveStore(nextState = state) {
  if (!nextState || typeof nextState !== "object") {
    throw new TypeError("Ukládaná data hotelu musí být objekt.");
  }
  state = nextState;
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }
  notify();
  return state;
}

export function updateStore(updater) {
  if (typeof updater !== "function") {
    throw new TypeError("Aktualizace storu musí být funkce.");
  }
  const updatedState = updater(state);
  return saveStore(updatedState === undefined ? state : updatedState);
}

export function resetStore() {
  return saveStore(createSeedData());
}

export function generateId(prefix = "id") {
  idCounter += 1;
  const randomPart = globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : `${Date.now().toString(36)}-${idCounter.toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
  return `${prefix}-${randomPart}`;
}

export function subscribe(listener) {
  if (typeof listener !== "function") {
    throw new TypeError("Posluchač změn musí být funkce.");
  }
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getAvailableRooms(datumPrijezdu, datumOdjezdu) {
  const arrival = new Date(datumPrijezdu);
  const departure = new Date(datumOdjezdu);
  if (Number.isNaN(arrival.getTime()) || Number.isNaN(departure.getTime()) || departure <= arrival) {
    throw new RangeError("Datum odjezdu musí být platné a pozdější než datum příjezdu.");
  }

  const reservationsByRoom = new Map();
  for (const reservation of state.reservations) {
    if (!ACTIVE_RESERVATION_STATUSES.includes(reservation.stav)) continue;
    const roomReservations = reservationsByRoom.get(reservation.pokojId) ?? [];
    roomReservations.push(reservation);
    reservationsByRoom.set(reservation.pokojId, roomReservations);
  }

  return state.rooms.filter((room) => {
    if (room.stav === RoomState.UDRZBA) return false;
    return !(reservationsByRoom.get(room.id) ?? []).some((reservation) => {
      const existingArrival = new Date(reservation.datumPrijezdu);
      const existingDeparture = new Date(reservation.datumOdjezdu);
      return existingArrival < departure && existingDeparture > arrival;
    });
  });
}

export function addAuditLog(bpmnTask, popis, { rezervaceId = null, pokojId = null } = {}) {
  if (!bpmnTask || !popis) {
    throw new TypeError("Záznam auditu vyžaduje BPMN ID a popis.");
  }
  const entry = {
    id: generateId("audit"),
    bpmnTask,
    popis,
    rezervaceId,
    pokojId,
    timestamp: new Date().toISOString(),
  };
  state.auditLog.push(entry);
  return entry;
}
