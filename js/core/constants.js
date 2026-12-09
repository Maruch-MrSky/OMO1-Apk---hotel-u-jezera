export const RoomState = Object.freeze({
  VOLNY: "VOLNY",
  REZERVOVANY: "REZERVOVANY",
  OBSAZENY: "OBSAZENY",
  UKLID: "UKLID",
  UDRZBA: "UDRZBA",
});

export const ReservationStatus = Object.freeze({
  CEKA_NA_PLATBU: "CEKA_NA_PLATBU",
  POTVRZENA: "POTVRZENA",
  PROBIHAJICI: "PROBIHAJICI",
  UKONCENA: "UKONCENA",
  ZRUSENA: "ZRUSENA",
  PROPADLA: "PROPADLA",
});

export const PaymentStatus = Object.freeze({
  CEKAJICI: "CEKAJICI",
  ZAPLACENA: "ZAPLACENA",
  ZAMITNUTA: "ZAMITNUTA",
  VRACENA: "VRACENA",
});

export const PinStatus = Object.freeze({
  AKTIVNI: "AKTIVNI",
  POUZITY: "POUZITY",
  DEAKTIVOVANY: "DEAKTIVOVANY",
});

export const CleaningResult = Object.freeze({
  CEKA: "CEKA",
  BEZ_ZAVAD: "BEZ_ZAVAD",
  ZAVADA: "ZAVADA",
});

export const Role = Object.freeze({
  HOST: "HOST",
  RECEPCNI: "RECEPCNI",
  UKLIZECKA: "UKLIZECKA",
});

export const BpmnId = Object.freeze({
  HOST_REZERVOVAT: "Task_Host_Rezervovat",
  HOST_ZAPLATIT: "Task_Host_Zaplatit",
  IS_POTVRDIT: "Task_IS_Potvrdit",
  IS_ZRUSIT: "Task_IS_Zrusit",
  GW_TRIAZ: "GW_Triaz",
  REC_ODBAVIT: "Task_Rec_Odbavit",
  IS_PIN: "Task_IS_PIN",
  VSTUP: "Catch_Vstup",
  TIMER_NOSHOW: "Catch_Timer_Noshow",
  IS_NOSHOW: "Task_IS_Noshow",
  HOST_CHECKOUT: "Task_Host_Checkout",
  CHECKOUT: "Catch_Checkout",
  TIMER_CHECKOUT: "Catch_Timer_Checkout",
  AND_SPLIT: "GW_AND_Split",
  IS_DEAKTIVOVAT: "Task_IS_Deaktivovat",
  IS_FAKTURA: "Task_IS_Faktura",
  UKL_UKLIDIT: "Task_Ukl_Uklidit",
  UKL_POTVRDIT: "Task_Ukl_Potvrdit",
  GW_ZAVADA: "GW_Zavada",
  IS_UVOLNIT: "Task_IS_Uvolnit",
  IS_ZAVADA: "Task_IS_Zavada",
  MIMO_TO_BE: "MIMO_TO_BE",
});

export const ACTIVE_RESERVATION_STATUSES = Object.freeze([
  ReservationStatus.CEKA_NA_PLATBU,
  ReservationStatus.POTVRZENA,
  ReservationStatus.PROBIHAJICI,
]);

export const RESERVATION_TRANSITIONS = Object.freeze({
  [ReservationStatus.CEKA_NA_PLATBU]: Object.freeze([
    ReservationStatus.POTVRZENA,
    ReservationStatus.ZRUSENA,
  ]),
  [ReservationStatus.POTVRZENA]: Object.freeze([
    ReservationStatus.PROBIHAJICI,
    ReservationStatus.PROPADLA,
    ReservationStatus.ZRUSENA,
  ]),
  [ReservationStatus.PROBIHAJICI]: Object.freeze([
    ReservationStatus.UKONCENA,
  ]),
  [ReservationStatus.UKONCENA]: Object.freeze([]),
  [ReservationStatus.ZRUSENA]: Object.freeze([]),
  [ReservationStatus.PROPADLA]: Object.freeze([]),
});

export const STATUS_LABELS = Object.freeze({
  [RoomState.VOLNY]: "Volný",
  [RoomState.REZERVOVANY]: "Rezervovaný",
  [RoomState.OBSAZENY]: "Obsazený",
  [RoomState.UKLID]: "Úklid",
  [RoomState.UDRZBA]: "Údržba",
  [ReservationStatus.CEKA_NA_PLATBU]: "Čeká na platbu",
  [ReservationStatus.POTVRZENA]: "Potvrzená",
  [ReservationStatus.PROBIHAJICI]: "Probíhající",
  [ReservationStatus.UKONCENA]: "Ukončená",
  [ReservationStatus.ZRUSENA]: "Zrušená",
  [ReservationStatus.PROPADLA]: "Propadlá",
  [PaymentStatus.CEKAJICI]: "Čekající",
  [PaymentStatus.ZAPLACENA]: "Zaplacená",
  [PaymentStatus.ZAMITNUTA]: "Zamítnutá",
  [PaymentStatus.VRACENA]: "Vrácená",
  [PinStatus.AKTIVNI]: "Aktivní",
  [PinStatus.POUZITY]: "Použitý",
  [PinStatus.DEAKTIVOVANY]: "Deaktivovaný",
  [CleaningResult.CEKA]: "Čeká na úklid",
  [CleaningResult.BEZ_ZAVAD]: "Bez závad",
  [CleaningResult.ZAVADA]: "Závada",
  [Role.HOST]: "Host",
  [Role.RECEPCNI]: "Recepční",
  [Role.UKLIZECKA]: "Uklízečka",
});

export const STATUS_BADGE_CLASSES = Object.freeze({
  [RoomState.VOLNY]: "badge badge--success",
  [RoomState.REZERVOVANY]: "badge badge--info",
  [RoomState.OBSAZENY]: "badge badge--warning",
  [RoomState.UKLID]: "badge badge--neutral",
  [RoomState.UDRZBA]: "badge badge--danger",
  [ReservationStatus.CEKA_NA_PLATBU]: "badge badge--warning",
  [ReservationStatus.POTVRZENA]: "badge badge--success",
  [ReservationStatus.PROBIHAJICI]: "badge badge--info",
  [ReservationStatus.UKONCENA]: "badge badge--neutral",
  [ReservationStatus.ZRUSENA]: "badge badge--danger",
  [ReservationStatus.PROPADLA]: "badge badge--danger",
  [PaymentStatus.CEKAJICI]: "badge badge--warning",
  [PaymentStatus.ZAPLACENA]: "badge badge--success",
  [PaymentStatus.ZAMITNUTA]: "badge badge--danger",
  [PaymentStatus.VRACENA]: "badge badge--info",
  [PinStatus.AKTIVNI]: "badge badge--success",
  [PinStatus.POUZITY]: "badge badge--neutral",
  [PinStatus.DEAKTIVOVANY]: "badge badge--danger",
  [CleaningResult.CEKA]: "badge badge--warning",
  [CleaningResult.BEZ_ZAVAD]: "badge badge--success",
  [CleaningResult.ZAVADA]: "badge badge--danger",
  [Role.HOST]: "badge badge--info",
  [Role.RECEPCNI]: "badge badge--neutral",
  [Role.UKLIZECKA]: "badge badge--neutral",
});
