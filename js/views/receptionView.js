import {
  CleaningResult,
  PinStatus,
  ReservationStatus,
  RoomState,
  STATUS_BADGE_CLASSES,
  STATUS_LABELS,
} from "../core/constants.js";
import { getStore } from "../core/store.js";
import { formatDateCs, formatDateTimeCs } from "../core/dateFormat.js";
import {
  cancelReservationByReception,
  finishMaintenance,
  issueBackupCard,
  receptionCheckIn,
} from "../core/processEngine.js";

const currencyFormatter = new Intl.NumberFormat("cs-CZ", {
  style: "currency",
  currency: "CZK",
  maximumFractionDigits: 0,
});
const filters = {
  reservationQuery: "",
  reservationStatus: "",
  checkInStatus: "",
  roomStatus: "",
};

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("cs-CZ")
    .trim();
}

function formatDate(value) {
  return escapeHtml(formatDateCs(value));
}

function formatDateTime(value) {
  return escapeHtml(formatDateTimeCs(value));
}

function badge(status) {
  return `<span class="${STATUS_BADGE_CLASSES[status] ?? "badge badge--neutral"}">${escapeHtml(STATUS_LABELS[status] ?? status)}</span>`;
}

function roomForReservation(reservation, store) {
  return store.rooms.find((room) => room.id === reservation.pokojId);
}

function guestForReservation(reservation, store) {
  return store.guests.find((guest) => guest.id === reservation.hostId);
}

function paymentsForReservation(reservationId, store) {
  return store.payments
    .filter((payment) => payment.rezervaceId === reservationId)
    .sort((left, right) => new Date(right.vytvoreno) - new Date(left.vytvoreno));
}

function pinsForReservation(reservationId, store) {
  return store.pins
    .filter((pin) => pin.rezervaceId === reservationId)
    .sort((left, right) => new Date(right.vytvoreno) - new Date(left.vytvoreno));
}

function reservationMatches(reservation, store) {
  const room = roomForReservation(reservation, store);
  const guest = guestForReservation(reservation, store);
  const searchText = normalizeText([
    guest?.jmeno,
    guest?.prijmeni,
    `${guest?.jmeno ?? ""} ${guest?.prijmeni ?? ""}`,
    reservation.id,
    room?.cislo,
  ].join(" "));
  const queryMatches = !filters.reservationQuery ||
    searchText.includes(normalizeText(filters.reservationQuery));
  const statusMatches = !filters.reservationStatus ||
    reservation.stav === filters.reservationStatus;
  const checkInMatches = !filters.checkInStatus ||
    (filters.checkInStatus === "DOKONCEN" && reservation.onlineCheckInDokoncen) ||
    (filters.checkInStatus === "NEDOKONCEN" && !reservation.onlineCheckInDokoncen);
  return queryMatches && statusMatches && checkInMatches;
}

function renderStatistics(store) {
  const states = [
    RoomState.VOLNY,
    RoomState.REZERVOVANY,
    RoomState.OBSAZENY,
    RoomState.UKLID,
    RoomState.UDRZBA,
  ];
  return `
    <section class="reception-stats" aria-label="Rychlé statistiky pokojů">
      ${states.map((status) => `
        <article class="stat-card stat-card--${status.toLowerCase()}">
          <span class="stat-card__count">${store.rooms.filter((room) => room.stav === status).length}</span>
          <span class="stat-card__label">${escapeHtml(STATUS_LABELS[status])}</span>
        </article>
      `).join("")}
    </section>
  `;
}

function renderAlerts(store) {
  const exceptions = store.cleanings.filter((cleaning) =>
    cleaning.vyjimka === "HOST_V_POKOJI" && cleaning.vysledek === CleaningResult.CEKA
  );
  const defectRooms = store.rooms.filter((room) => {
    if (room.stav !== RoomState.UDRZBA) return false;
    return lastCleaningForRoom(room.id, store)?.vysledek === CleaningResult.ZAVADA;
  });
  if (!exceptions.length && !defectRooms.length) return "";
  return `
    <section class="reception-alerts" aria-label="Upozornění vyžadující pozornost">
      ${exceptions.map((cleaning) => {
        const room = store.rooms.find((item) => item.id === cleaning.pokojId);
        return `
          <article class="alert-card alert-card--warning" role="alert">
            <strong>Host je stále na pokoji po 10:00</strong>
            <span>Pokoj č. ${escapeHtml(room?.cislo ?? "—")} · nahlášeno ${formatDateTime(cleaning.nahlasenoRecepci)}</span>
            ${cleaning.rezervaceId ? `<span>Rezervace ${escapeHtml(cleaning.rezervaceId)}</span>` : ""}
          </article>
        `;
      }).join("")}
      ${defectRooms.map((room) => {
        const cleaning = store.cleanings
          .filter((item) => item.pokojId === room.id && item.vysledek === CleaningResult.ZAVADA)
          .sort((left, right) => new Date(right.vytvoreno) - new Date(left.vytvoreno))[0];
        return `
          <article class="alert-card alert-card--danger" role="alert">
            <strong>Nová závada · pokoj č. ${escapeHtml(room.cislo)}</strong>
            <span>${escapeHtml(cleaning?.poznamka || "Při úklidu byla zaznamenána závada.")}</span>
          </article>
        `;
      }).join("")}
    </section>
  `;
}

function renderReservationActions(reservation, store) {
  const hasPin = pinsForReservation(reservation.id, store)
    .some((pin) => pin.stav === PinStatus.AKTIVNI);
  const hasOutage = store.simulationFlags.lockOutage || store.simulationFlags.networkOutage;
  const buttons = [];

  if (reservation.stav === ReservationStatus.POTVRZENA &&
      !reservation.onlineCheckInDokoncen && !hasPin) {
    buttons.push(`
      <button class="button button--primary button--compact" type="button" data-action="reception-checkin" data-reservation-id="${escapeHtml(reservation.id)}">
        Odbavit hosta a vydat PIN
      </button>
    `);
  } else if (reservation.stav === ReservationStatus.POTVRZENA &&
      !reservation.onlineCheckInDokoncen && hasPin) {
    buttons.push('<span class="help-text">PIN již byl vydán.</span>');
  }

  if (reservation.stav === ReservationStatus.POTVRZENA) {
    buttons.push(`
      <button class="button button--secondary button--compact" type="button" data-action="backup-card" data-reservation-id="${escapeHtml(reservation.id)}" ${hasOutage ? "" : "disabled"} title="${hasOutage ? "Nouzové odbavení při výpadku" : "Dostupné pouze při výpadku zámku nebo sítě"}">
        Vydat záložní fyzickou kartu
      </button>
    `);
  }

  const mayCancel = reservation.stav === ReservationStatus.CEKA_NA_PLATBU ||
    (reservation.stav === ReservationStatus.POTVRZENA &&
      new Date(`${reservation.datumPrijezdu}T00:00:00`) > new Date());
  if (mayCancel) {
    buttons.push(`
      <button class="button button--danger button--compact" type="button" data-action="cancel-reservation" data-reservation-id="${escapeHtml(reservation.id)}">
        Zrušit rezervaci
      </button>
    `);
  }

  buttons.push(`
    <button class="button button--secondary button--compact" type="button" data-action="reservation-detail" data-reservation-id="${escapeHtml(reservation.id)}">
      Detail rezervace
    </button>
  `);
  return `<div class="table-actions">${buttons.join("")}</div>`;
}

function renderReservationRows(store) {
  const reservations = store.reservations.filter((reservation) =>
    reservationMatches(reservation, store)
  );
  if (!reservations.length) {
    return '<tr><td class="table-empty" colspan="7">Žádné rezervace neodpovídají zadaným filtrům.</td></tr>';
  }
  return reservations.map((reservation) => {
    const guest = guestForReservation(reservation, store);
    const room = roomForReservation(reservation, store);
    const attempts = paymentsForReservation(reservation.id, store);
    const lastPayment = attempts[0];
    return `
      <tr>
        <td class="table-id">${escapeHtml(reservation.id)}</td>
        <td>${escapeHtml(guest ? `${guest.jmeno} ${guest.prijmeni}` : "Host nenalezen")}</td>
        <td>${escapeHtml(room?.cislo ?? "—")}</td>
        <td>${badge(reservation.stav)}</td>
        <td>${reservation.onlineCheckInDokoncen ? '<span class="badge badge--success">Dokončen</span>' : '<span class="badge badge--neutral">Nedokončen</span>'}</td>
        <td>${lastPayment ? `${badge(lastPayment.stav)}<small class="table-subtext">${attempts.length} ${attempts.length === 1 ? "pokus" : "pokusy"}</small>` : "—"}</td>
        <td>${renderReservationActions(reservation, store)}</td>
      </tr>
    `;
  }).join("");
}

function renderReservationStatusOptions() {
  return Object.values(ReservationStatus).map((status) => `
    <option value="${status}" ${filters.reservationStatus === status ? "selected" : ""}>
      ${escapeHtml(STATUS_LABELS[status])}
    </option>
  `).join("");
}

function lastCleaningForRoom(roomId, store) {
  return store.cleanings
    .filter((cleaning) => cleaning.pokojId === roomId)
    .sort((left, right) => new Date(right.vytvoreno) - new Date(left.vytvoreno))[0];
}

function renderRoomCards(store, employee) {
  const rooms = store.rooms.filter((room) =>
    !filters.roomStatus || room.stav === filters.roomStatus
  );
  if (!rooms.length) return '<p class="empty-state">Pro zvolený stav nebyly nalezeny žádné pokoje.</p>';
  return rooms.map((room) => {
    const cleaning = lastCleaningForRoom(room.id, store);
    const maintenanceAction = room.stav === RoomState.UDRZBA
      ? `
        <div class="maintenance-note">
          <strong>Poslední poznámka k závadě</strong>
          <p>${escapeHtml(cleaning?.poznamka || "K závadě nebyla přidána poznámka.")}</p>
        </div>
        <button class="button button--secondary button--compact" type="button" data-action="finish-maintenance" data-room-id="${escapeHtml(room.id)}">
          Dokončit údržbu → předat k úklidu
        </button>
        <small class="out-of-scope-note">Doplňková akce mimo základní TO-BE</small>
      `
      : "";
    return `
      <article class="room-overview-card">
        <div class="card-title-row">
          <h3>Pokoj č. ${escapeHtml(room.cislo)}</h3>
          ${badge(room.stav)}
        </div>
        <p>${escapeHtml(room.popis)}</p>
        <dl class="room-overview-card__facts">
          <div><dt>Kapacita</dt><dd>${escapeHtml(room.kapacita)} ${room.kapacita === 1 ? "osoba" : "osoby"}</dd></div>
          <div><dt>Cena za noc</dt><dd>${currencyFormatter.format(room.cenaZaNoc)}</dd></div>
        </dl>
        ${maintenanceAction}
      </article>
    `;
  }).join("");
}

function invoiceEmailFor(invoice, store) {
  const reservation = store.reservations.find((item) => item.id === invoice.rezervaceId);
  const guest = reservation && guestForReservation(reservation, store);
  if (!guest?.email) return null;
  return store.sentEmails.find((email) =>
    email.type === "FAKTURA" &&
    email.to === guest.email &&
    email.subject.includes(invoice.cislo)
  ) ?? null;
}

function renderInvoiceRows(store) {
  if (!store.invoices.length) {
    return '<tr><td class="table-empty" colspan="7">Zatím nebyly vystaveny žádné faktury.</td></tr>';
  }
  return [...store.invoices]
    .sort((left, right) => new Date(right.vystaveno) - new Date(left.vystaveno))
    .map((invoice) => {
      const reservation = store.reservations.find((item) => item.id === invoice.rezervaceId);
      const guest = reservation && guestForReservation(reservation, store);
      const email = invoiceEmailFor(invoice, store);
      return `
        <tr>
          <td>${escapeHtml(invoice.cislo)}</td>
          <td class="table-id">${escapeHtml(invoice.rezervaceId)}</td>
          <td>${escapeHtml(guest ? `${guest.jmeno} ${guest.prijmeni}` : "Host nenalezen")}</td>
          <td>${currencyFormatter.format(invoice.castka)}</td>
          <td>${formatDateTime(invoice.vystaveno)}</td>
          <td class="table-email">${escapeHtml(guest?.email ?? "—")}</td>
          <td>${email ? '<span class="badge badge--success">Odeslána</span>' : '<span class="badge badge--warning">E-mail neodeslán</span>'}</td>
          <td><button class="button button--secondary button--compact" type="button" data-action="invoice-detail" data-invoice-id="${escapeHtml(invoice.id)}">Zobrazit</button></td>
        </tr>
      `;
    }).join("");
}

export function renderReceptionView(employee) {
  const store = getStore();
  return `
    <div class="page-heading">
      <p class="eyebrow">Pracovní přehled · Recepce</p>
      <h1>Recepční přehled</h1>
      <p>Dobrý den, ${escapeHtml(employee.jmeno)}. Zde můžete spravovat příjezdy, pokoje a faktury.</p>
    </div>
    ${renderStatistics(store)}
    ${renderAlerts(store)}

    <section class="section-card reception-section" aria-labelledby="reception-reservations-heading">
      <div class="section-heading">
        <div>
          <h2 id="reception-reservations-heading">Rezervace</h2>
          <p>Vyhledávejte podle hosta, ID rezervace nebo čísla pokoje.</p>
        </div>
      </div>
      <div class="filter-bar">
        <label class="field filter-bar__search" for="reservation-search">
          Hledat rezervaci
          <input id="reservation-search" type="search" value="${escapeHtml(filters.reservationQuery)}" placeholder="Jméno, ID rezervace nebo pokoj">
        </label>
        <label class="field" for="reservation-status-filter">
          Stav rezervace
          <select id="reservation-status-filter">
            <option value="">Všechny stavy</option>
            ${renderReservationStatusOptions()}
          </select>
        </label>
        <label class="field" for="checkin-filter">
          Online check-in
          <select id="checkin-filter">
            <option value="" ${filters.checkInStatus === "" ? "selected" : ""}>Všechny</option>
            <option value="DOKONCEN" ${filters.checkInStatus === "DOKONCEN" ? "selected" : ""}>Dokončen</option>
            <option value="NEDOKONCEN" ${filters.checkInStatus === "NEDOKONCEN" ? "selected" : ""}>Nedokončen</option>
          </select>
        </label>
      </div>
      <div class="table-scroll" role="region" aria-label="Tabulka rezervací" tabindex="0">
        <table class="data-table">
          <thead>
            <tr><th>ID rezervace</th><th>Host</th><th>Pokoj</th><th>Stav</th><th>Online check-in</th><th>Poslední platba</th><th>Akce</th></tr>
          </thead>
          <tbody id="reservation-table-body">${renderReservationRows(store)}</tbody>
        </table>
      </div>
    </section>

    <section class="section-card reception-section" aria-labelledby="rooms-heading">
      <div class="section-heading">
        <div>
          <h2 id="rooms-heading">Pokoje a údržba</h2>
          <p>Změny po dokončení úklidu se promítají okamžitě.</p>
        </div>
        <label class="field room-filter" for="room-status-filter">
          Filtrovat pokoje
          <select id="room-status-filter">
            <option value="">Všechny stavy</option>
            ${Object.values(RoomState).map((status) => `
              <option value="${status}" ${filters.roomStatus === status ? "selected" : ""}>${escapeHtml(STATUS_LABELS[status])}</option>
            `).join("")}
          </select>
        </label>
      </div>
      <div id="room-overview-grid" class="room-overview-grid">${renderRoomCards(store, employee)}</div>
    </section>

    <section class="section-card reception-section" aria-labelledby="invoices-heading">
      <div class="section-heading">
        <div>
          <h2 id="invoices-heading">Vystavené faktury</h2>
          <p>Stav odeslání se odvozuje od simulované e-mailové schránky.</p>
        </div>
      </div>
      <div class="table-scroll" role="region" aria-label="Tabulka faktur" tabindex="0">
        <table class="data-table">
          <thead>
            <tr><th>Faktura</th><th>Rezervace</th><th>Host</th><th>Částka</th><th>Vystaveno</th><th>E-mail příjemce</th><th>Odeslání</th><th>Detail</th></tr>
          </thead>
          <tbody>${renderInvoiceRows(store)}</tbody>
        </table>
      </div>
    </section>
  `;
}

function showReservationDetail(reservationId) {
  const store = getStore();
  const reservation = store.reservations.find((item) => item.id === reservationId);
  if (!reservation) throw new Error("Rezervace již není dostupná.");
  const guest = guestForReservation(reservation, store);
  const room = roomForReservation(reservation, store);
  const payments = paymentsForReservation(reservationId, store);
  const pins = pinsForReservation(reservationId, store);
  const invoice = store.invoices.find((item) => item.rezervaceId === reservationId);
  const pinRows = pins.length
    ? pins.map((pin) => `
      <li>${badge(pin.stav)} · PIN ${escapeHtml(pin.pinKod)} · ${formatDate(pin.platnostOd.slice(0, 10))} – ${formatDate(pin.platnostDo.slice(0, 10))}</li>
    `).join("")
    : "<li>PIN zatím nebyl vydán.</li>";
  const paymentRows = payments.length
    ? payments.map((payment) => `
      <li>${formatDateTime(payment.vytvoreno)} · ${badge(payment.stav)} · ${currencyFormatter.format(payment.castka)}${payment.transakceId ? ` · ${escapeHtml(payment.transakceId)}` : ""}</li>
    `).join("")
    : "<li>Bez platebních pokusů.</li>";

  globalThis.openModal(`Detail rezervace ${reservation.id}`, `
    <dl class="detail-grid">
      <div><dt>Host</dt><dd>${escapeHtml(guest ? `${guest.jmeno} ${guest.prijmeni}` : "Host nenalezen")}</dd></div>
      <div><dt>E-mail</dt><dd>${escapeHtml(guest?.email ?? "—")}</dd></div>
      <div><dt>Telefon</dt><dd>${escapeHtml(guest?.telefon ?? "—")}</dd></div>
      <div><dt>Pokoj</dt><dd>${escapeHtml(room?.cislo ?? "—")}</dd></div>
      <div><dt>Termín</dt><dd>${formatDate(reservation.datumPrijezdu)} – ${formatDate(reservation.datumOdjezdu)}</dd></div>
      <div><dt>Stav</dt><dd>${badge(reservation.stav)}</dd></div>
    </dl>
    <h3 class="modal-subheading">Platební pokusy</h3>
    <ul class="detail-list">${paymentRows}</ul>
    <h3 class="modal-subheading">PINy</h3>
    <ul class="detail-list">${pinRows}</ul>
    <h3 class="modal-subheading">Faktura</h3>
    <p>${invoice ? `${escapeHtml(invoice.cislo)} · ${currencyFormatter.format(invoice.castka)} · ${formatDateTime(invoice.vystaveno)}` : "Faktura zatím nebyla vystavena."}</p>
  `);
}

function showInvoiceDetail(invoiceId) {
  const store = getStore();
  const invoice = store.invoices.find((item) => item.id === invoiceId);
  if (!invoice) throw new Error("Faktura již není dostupná.");
  const reservation = store.reservations.find((item) => item.id === invoice.rezervaceId);
  const guest = reservation && guestForReservation(reservation, store);
  const email = invoiceEmailFor(invoice, store);
  globalThis.openModal(`Detail faktury ${invoice.cislo}`, `
    <dl class="detail-grid">
      <div><dt>Číslo faktury</dt><dd>${escapeHtml(invoice.cislo)}</dd></div>
      <div><dt>Rezervace</dt><dd>${escapeHtml(invoice.rezervaceId)}</dd></div>
      <div><dt>Host</dt><dd>${escapeHtml(guest ? `${guest.jmeno} ${guest.prijmeni}` : "Host nenalezen")}</dd></div>
      <div><dt>E-mail příjemce</dt><dd>${escapeHtml(guest?.email ?? "—")}</dd></div>
      <div><dt>Částka</dt><dd>${currencyFormatter.format(invoice.castka)}</dd></div>
      <div><dt>Vystaveno</dt><dd>${formatDateTime(invoice.vystaveno)}</dd></div>
      <div><dt>Stav odeslání</dt><dd>${email ? "Odeslána e-mailem" : "E-mail neodeslán"}</dd></div>
      <div><dt>Stav faktury</dt><dd>${escapeHtml(invoice.stav)}</dd></div>
    </dl>
  `);
}

function showCancelConfirmation(reservationId, employee) {
  const reservation = getStore().reservations.find((item) => item.id === reservationId);
  if (!reservation) throw new Error("Rezervace již není dostupná.");
  const isConfirmed = reservation.stav === ReservationStatus.POTVRZENA;
  const modal = globalThis.openModal("Potvrdit storno rezervace", `
    <p>Opravdu chcete zrušit rezervaci <strong>${escapeHtml(reservation.id)}</strong>?</p>
    ${isConfirmed
      ? `<p>Bude vrácena plná částka <strong>${currencyFormatter.format(reservation.castkaCelkem)}</strong>, aktivní PIN bude deaktivován a host obdrží potvrzení e-mailem.</p>`
      : "<p>Rezervace čekající na platbu bude zrušena; platba nebyla přijata.</p>"}
    <p class="payment-status" data-cancel-status role="status"></p>
    <div class="modal__actions">
      <button class="button button--danger" type="button" data-confirm-cancel>Potvrdit storno</button>
      <button class="button button--secondary" type="button" data-dismiss-cancel>Zpět</button>
    </div>
  `);
  modal.querySelector("[data-dismiss-cancel]").addEventListener("click", () => {
    globalThis.closeModal();
  });
  modal.querySelector("[data-confirm-cancel]").addEventListener("click", () => {
    try {
      const result = cancelReservationByReception(reservationId, employee.id);
      globalThis.closeModal();
      globalThis.showToast(
        result.refund
          ? "Rezervace byla zrušena, platba vrácena a host informován e-mailem."
          : "Rezervace čekající na platbu byla zrušena.",
        "success",
      );
    } catch (error) {
      modal.querySelector("[data-cancel-status]").textContent = error.message;
      globalThis.showToast(error.message, "error");
    }
  });
}

function refreshReservationTable(root, employee) {
  root.querySelector("#reservation-table-body").innerHTML = renderReservationRows(getStore());
  bindReservationActions(root, employee);
}

function bindReservationActions(root, employee) {
  root.querySelectorAll('[data-action="reception-checkin"]').forEach((button) => {
    button.addEventListener("click", () => {
      try {
        const pin = receptionCheckIn(button.dataset.reservationId, employee.id);
        globalThis.showToast("Host byl odbaven. PIN je připraven k předání.", "success");
        globalThis.openModal("PIN pro hosta", `
          <p>Pokojový PIN lze hostovi předat osobně. Současně byl odeslán e-mailem.</p>
          <p class="pin-code">${escapeHtml(pin.pinKod)}</p>
          <p>Platnost ${formatDate(pin.platnostOd.slice(0, 10))} – ${formatDate(pin.platnostDo.slice(0, 10))}</p>
        `);
      } catch (error) {
        globalThis.showToast(error.message, "error");
      }
    });
  });
  root.querySelectorAll('[data-action="backup-card"]').forEach((button) => {
    button.addEventListener("click", () => {
      try {
        issueBackupCard(button.dataset.reservationId, employee?.id);
        globalThis.showToast("Záložní fyzická karta byla vydána a rezervace je odbavena.", "success");
      } catch (error) {
        globalThis.showToast(error.message, "error");
      }
    });
  });
  root.querySelectorAll('[data-action="reservation-detail"]').forEach((button) => {
    button.addEventListener("click", () => {
      try {
        showReservationDetail(button.dataset.reservationId);
      } catch (error) {
        globalThis.showToast(error.message, "error");
      }
    });
  });
  root.querySelectorAll('[data-action="cancel-reservation"]').forEach((button) => {
    button.addEventListener("click", () => {
      try {
        showCancelConfirmation(button.dataset.reservationId, employee);
      } catch (error) {
        globalThis.showToast(error.message, "error");
      }
    });
  });
}

export function bindReceptionView(root, employee) {
  const search = root.querySelector("#reservation-search");
  search.addEventListener("input", () => {
    filters.reservationQuery = search.value;
    refreshReservationTable(root, employee);
  });
  root.querySelector("#reservation-status-filter").addEventListener("change", (event) => {
    filters.reservationStatus = event.target.value;
    refreshReservationTable(root, employee);
  });
  root.querySelector("#checkin-filter").addEventListener("change", (event) => {
    filters.checkInStatus = event.target.value;
    refreshReservationTable(root, employee);
  });
  root.querySelector("#room-status-filter").addEventListener("change", (event) => {
    filters.roomStatus = event.target.value;
    root.querySelector("#room-overview-grid").innerHTML = renderRoomCards(getStore(), employee);
    bindRoomActions(root, employee);
  });
  bindReservationActions(root, employee);
  bindRoomActions(root, employee);
  root.querySelectorAll('[data-action="invoice-detail"]').forEach((button) => {
    button.addEventListener("click", () => {
      try {
        showInvoiceDetail(button.dataset.invoiceId);
      } catch (error) {
        globalThis.showToast(error.message, "error");
      }
    });
  });
}

function bindRoomActions(root, employee) {
  root.querySelectorAll('[data-action="finish-maintenance"]').forEach((button) => {
    button.addEventListener("click", () => {
      try {
        finishMaintenance(button.dataset.roomId, employee.id);
        globalThis.showToast("Údržba byla dokončena. Pokoj byl předán k úklidu.", "success");
      } catch (error) {
        globalThis.showToast(error.message, "error");
      }
    });
  });
}
