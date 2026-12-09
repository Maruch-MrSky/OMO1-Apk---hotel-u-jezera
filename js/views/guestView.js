import {
  CleaningResult,
  PaymentStatus,
  PinStatus,
  ReservationStatus,
  STATUS_BADGE_CLASSES,
  STATUS_LABELS,
} from "../core/constants.js";
import {
  getAvailableRooms,
  getStore,
} from "../core/store.js";
import { formatDateCs, formatDateTimeCs } from "../core/dateFormat.js";
import {
  completeOnlineCheckIn,
  createReservation,
  enterRoomWithPin,
  executeCheckout,
  payReservation,
} from "../core/processEngine.js";

const currencyFormatter = new Intl.NumberFormat("cs-CZ", {
  style: "currency",
  currency: "CZK",
  maximumFractionDigits: 0,
});
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function localDateOffset(days) {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function formatDate(value) {
  return escapeHtml(formatDateCs(value));
}

function formatDateTime(value) {
  return escapeHtml(formatDateTimeCs(value));
}

function countNights(arrival, departure) {
  return Math.round((new Date(`${departure}T00:00:00`) - new Date(`${arrival}T00:00:00`)) / 86400000);
}

function badge(status) {
  return `<span class="${STATUS_BADGE_CLASSES[status] ?? "badge badge--neutral"}">${escapeHtml(STATUS_LABELS[status] ?? status)}</span>`;
}

function roomCard(room, selectedId, stayNights) {
  const stayPrice = room.cenaZaNoc * stayNights;
  return `
    <label class="room-card">
      <span class="room-card__top">
        <span>
          <span class="room-card__select">
            <input type="radio" name="pokojId" value="${escapeHtml(room.id)}" ${room.id === selectedId ? "checked" : ""} required>
            Pokoj č. ${escapeHtml(room.cislo)}
          </span>
        </span>
      </span>
      <p class="room-card__description">${escapeHtml(room.popis)}</p>
      <span class="room-card__facts">
        <span>Kapacita ${escapeHtml(room.kapacita)} ${room.kapacita === 1 ? "osoba" : "osoby"}</span>
        <span>${currencyFormatter.format(room.cenaZaNoc)} / noc</span>
      </span>
      <span class="room-card__price">${currencyFormatter.format(stayPrice)} za ${stayNights} ${stayNights === 1 ? "noc" : "noci"}</span>
    </label>
  `;
}

function renderRoomOptions(arrival, departure, selectedId = "") {
  const roomList = document.getElementById("available-room-list");
  const message = document.getElementById("availability-message");
  const roomCountInput = document.getElementById("guest-count");
  if (!roomList || !message) return;

  const nights = countNights(arrival, departure);
  if (!arrival || !departure || nights < 1) {
    roomList.innerHTML = "";
    message.textContent = "Vyberte platný termín, kdy je datum odjezdu pozdější než datum příjezdu.";
    return;
  }

  try {
    const rooms = getAvailableRooms(arrival, departure);
    if (!rooms.length) {
      roomList.innerHTML = '<p class="empty-state">V tomto termínu nejsou dostupné žádné pokoje. Zkuste upravit data pobytu.</p>';
      message.textContent = "Dostupnost se kontroluje podle rezervací a stavu údržby.";
      return;
    }
    const selectedRoom = rooms.find((room) => room.id === selectedId) ?? rooms[0];
    roomList.innerHTML = rooms.map((room) => roomCard(room, selectedRoom.id, nights)).join("");
    message.textContent = `Dostupné pokoje pro ${nights} ${nights === 1 ? "noc" : "noci"}.`;
    if (roomCountInput) roomCountInput.max = String(selectedRoom.kapacita);
  } catch (error) {
    roomList.innerHTML = "";
    message.textContent = error.message;
  }
}

function getGuestReservations(guestId) {
  return getStore().reservations
    .filter((reservation) => reservation.hostId === guestId)
    .sort((left, right) => new Date(right.vytvoreno) - new Date(left.vytvoreno));
}

function paymentHistory(reservation) {
  const payments = getStore().payments
    .filter((payment) => payment.rezervaceId === reservation.id)
    .sort((left, right) => new Date(left.vytvoreno) - new Date(right.vytvoreno));
  if (!payments.length) return '<p class="help-text">Zatím bez platebních pokusů.</p>';
  return `
    <div class="payment-history">
      <h4>Historie platebních pokusů</h4>
      <ul>
        ${payments.map((payment) => `
          <li>
            ${formatDateTime(payment.vytvoreno)} · ${badge(payment.stav)}
            · ${currencyFormatter.format(payment.castka)}
            ${payment.transakceId ? `· transakce ${escapeHtml(payment.transakceId)}` : ""}
          </li>
        `).join("")}
      </ul>
    </div>
  `;
}

function lockWidget(reservation, pin) {
  return `
    <div class="pin-panel">
      <div class="card-title-row">
        <h4>Simulátor chytrého zámku dveří</h4>
        ${badge(pin.stav)}
      </div>
      <p class="pin-facts">
        <span>PIN <strong class="pin-code">${escapeHtml(pin.pinKod)}</strong></span>
        <span>Platnost ${formatDate(pin.platnostOd.slice(0, 10))} – ${formatDate(pin.platnostDo.slice(0, 10))}</span>
      </p>
      <button class="button button--secondary" type="button" data-action="open-lock" data-reservation-id="${escapeHtml(reservation.id)}">Otevřít simulátor zámku</button>
    </div>
  `;
}

function pinForReservation(reservationId) {
  return getStore().pins
    .filter((pin) => pin.rezervaceId === reservationId)
    .sort((left, right) => new Date(right.vytvoreno) - new Date(left.vytvoreno))[0];
}

function renderReservation(reservation) {
  const store = getStore();
  const room = store.rooms.find((item) => item.id === reservation.pokojId);
  const roomNumber = room?.cislo ?? reservation.pokojId;
  const pin = pinForReservation(reservation.id);
  const actions = [];

  if (reservation.stav === ReservationStatus.CEKA_NA_PLATBU) {
    actions.push(`<button class="button button--primary" type="button" data-action="pay" data-reservation-id="${escapeHtml(reservation.id)}">Zaplatit rezervaci</button>`);
  }

  let checkInMessage = "";
  if (reservation.stav === ReservationStatus.POTVRZENA) {
    const hasActivePin = pin?.stav === PinStatus.AKTIVNI;
    if (!reservation.onlineCheckInDokoncen && !hasActivePin) {
      actions.push(`<button class="button button--primary" type="button" data-action="online-checkin" data-reservation-id="${escapeHtml(reservation.id)}">Dokončit online check-in</button>`);
    } else if (!reservation.onlineCheckInDokoncen && hasActivePin) {
      checkInMessage = '<p class="help-text">PIN byl již vydán při odbavení na recepci.</p>';
    }
  }

  if (reservation.stav === ReservationStatus.PROBIHAJICI) {
    actions.push(`<button class="button button--primary" type="button" data-action="checkout" data-reservation-id="${escapeHtml(reservation.id)}">Provést online check-out</button>`);
  }

  const lock = pin ? lockWidget(reservation, pin) : "";

  return `
    <article class="reservation-card">
      <div class="card-title-row">
        <h3>Pokoj č. ${escapeHtml(roomNumber)}</h3>
        ${badge(reservation.stav)}
      </div>
      <p class="reservation-facts">
        <span>${formatDate(reservation.datumPrijezdu)} – ${formatDate(reservation.datumOdjezdu)}</span>
        <strong>${currencyFormatter.format(reservation.castkaCelkem)}</strong>
      </p>
      ${checkInMessage}
      ${actions.length ? `<div class="reservation-card__actions">${actions.join("")}</div>` : ""}
      ${lock}
      ${paymentHistory(reservation)}
    </article>
  `;
}

function renderEmails(guest, reservations) {
  const reservationIds = new Set(reservations.map((reservation) => reservation.id));
  const emails = getStore().sentEmails
    .filter((email) => email.to === guest.email)
    .sort((left, right) => new Date(right.odeslano) - new Date(left.odeslano));
  const invoices = getStore().invoices
    .filter((invoice) => reservationIds.has(invoice.rezervaceId))
    .sort((left, right) => new Date(right.vystaveno) - new Date(left.vystaveno));

  return `
    <section class="section-card" aria-labelledby="mail-heading">
      <div class="section-heading">
        <div>
          <h2 id="mail-heading">Moje e-maily a faktury</h2>
          <p>Simulovaná schránka pro PINy a doklady zaslané na ${escapeHtml(guest.email)}.</p>
        </div>
      </div>
      ${emails.length
        ? `<div class="mail-list">${emails.map((email) => `
          <article class="mail-card">
            <div class="card-title-row"><h3>${escapeHtml(email.subject)}</h3><span class="badge badge--info">${escapeHtml(email.type)}</span></div>
            <p class="mail-card__meta">Odesláno ${formatDateTime(email.odeslano)}</p>
            <p class="mail-card__body">${escapeHtml(email.body)}</p>
          </article>
        `).join("")}</div>`
        : '<p class="empty-state">Ve schránce zatím nejsou žádné odeslané e-maily.</p>'}
      <h3 class="subsection-title">Vystavené faktury</h3>
      ${invoices.length
        ? `<div class="invoice-list">${invoices.map((invoice) => `
          <article class="invoice-card">
            <div class="card-title-row"><h3>${escapeHtml(invoice.cislo)}</h3>${badge(invoice.stav)}</div>
            <p class="invoice-card__meta">Vystaveno ${formatDateTime(invoice.vystaveno)}</p>
            <p>${currencyFormatter.format(invoice.castka)}</p>
            <button class="button button--secondary" type="button" data-action="show-invoice" data-invoice-id="${escapeHtml(invoice.id)}">Zobrazit fakturu</button>
          </article>
        `).join("")}</div>`
        : '<p class="empty-state">Zatím nemáte vystavenou žádnou fakturu.</p>'}
    </section>
  `;
}

export function renderGuestView(guest) {
  const reservations = getGuestReservations(guest.id);
  const today = localDateOffset(0);
  const arrival = localDateOffset(14);
  const departure = localDateOffset(16);
  const firstName = escapeHtml(guest.jmeno);

  return `
    <div class="page-heading">
      <p class="eyebrow">Klientská zóna</p>
      <h1>Dobrý den, ${firstName}</h1>
      <p>Zde můžete vytvořit rezervaci, spravovat svůj pobyt a zkontrolovat zprávy od hotelu.</p>
    </div>

    <section class="section-card" aria-labelledby="new-reservation-heading">
      <div class="section-heading">
        <div>
          <h2 id="new-reservation-heading">Nová rezervace</h2>
          <p>Vyberte termín pobytu. Dostupnost pokojů se aktualizuje podle vašich dat.</p>
        </div>
      </div>
      <form id="reservation-form">
        <div class="form-grid">
          <label class="field" for="arrival-date">
            Datum příjezdu
            <span class="date-picker">
              <span class="date-picker__value" data-date-display="arrival-date" aria-hidden="true">${formatDateCs(arrival)}</span>
              <span class="date-picker__icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" focusable="false"><rect x="3.5" y="5" width="17" height="16" rx="2"></rect><path d="M7.5 3.5v3M16.5 3.5v3M3.5 9.5h17"></path></svg>
              </span>
              <input id="arrival-date" class="date-picker__input" name="datumPrijezdu" type="date" min="${today}" value="${arrival}" required>
            </span>
          </label>
          <label class="field" for="departure-date">
            Datum odjezdu
            <span class="date-picker">
              <span class="date-picker__value" data-date-display="departure-date" aria-hidden="true">${formatDateCs(departure)}</span>
              <span class="date-picker__icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" focusable="false"><rect x="3.5" y="5" width="17" height="16" rx="2"></rect><path d="M7.5 3.5v3M16.5 3.5v3M3.5 9.5h17"></path></svg>
              </span>
              <input id="departure-date" class="date-picker__input" name="datumOdjezdu" type="date" min="${today}" value="${departure}" required>
            </span>
          </label>
        </div>
        <div class="section-heading availability-heading">
          <div>
            <h2 class="section-subheading">Dostupné pokoje</h2>
            <p id="availability-message" class="help-text">Načítám dostupnost…</p>
          </div>
        </div>
        <div id="available-room-list" class="room-list" aria-live="polite"></div>
        <div class="form-grid form-grid--three contact-grid">
          <label class="field" for="guest-name">
            Jméno hosta
            <input id="guest-name" value="${escapeHtml(`${guest.jmeno} ${guest.prijmeni}`)}" readonly>
          </label>
          <label class="field" for="guest-email">
            E-mail
            <input id="guest-email" type="email" value="${escapeHtml(guest.email)}" readonly>
          </label>
          <label class="field" for="guest-phone">
            Telefon
            <input id="guest-phone" type="tel" value="${escapeHtml(guest.telefon)}" readonly>
          </label>
          <label class="field" for="guest-count">
            Počet osob
            <input id="guest-count" name="pocetOsob" type="number" min="1" value="1" required>
          </label>
        </div>
        <p class="help-text">Kontaktní údaje jsou převzaty z profilu přihlášeného hosta. Údaje o platební kartě nikam nezadáváte.</p>
        <div class="form-actions">
          <button class="button button--primary" type="submit">Vytvořit rezervaci</button>
        </div>
      </form>
    </section>

    <section class="section-card" aria-labelledby="reservations-heading">
      <div class="section-heading">
        <div>
          <h2 id="reservations-heading">Moje rezervace</h2>
          <p>Přehled obsahuje pouze rezervace přihlášeného hosta.</p>
        </div>
      </div>
      ${reservations.length
        ? `<div class="reservation-list">${reservations.map(renderReservation).join("")}</div>`
        : '<p class="empty-state">Zatím nemáte žádné rezervace. Můžete si vybrat pokoj výše.</p>'}
    </section>
    ${renderEmails(guest, reservations)}
  `;
}

function showPaymentDialog(reservation) {
  const modal = globalThis.openModal("Simulovaná platební brána", `
    <p>Rezervace <strong>${escapeHtml(reservation.id)}</strong> · ${currencyFormatter.format(reservation.castkaCelkem)}</p>
    <p>Simulace nepřijímá ani neukládá údaje platební karty.</p>
    <p class="payment-status" id="payment-status" role="status"></p>
    <div class="modal__actions">
      <button class="button button--primary" type="button" data-payment-result="success">Zaplatit úspěšně</button>
      <button class="button button--danger" type="button" data-payment-result="failure">Simulovat zamítnutí platby</button>
    </div>
  `);
  modal.querySelectorAll("[data-payment-result]").forEach((button) => {
    button.addEventListener("click", () => {
      const shouldSucceed = button.dataset.paymentResult === "success";
      try {
        const payment = payReservation({ rezervaceId: reservation.id, shouldSucceed });
        if (payment.stav === PaymentStatus.ZAPLACENA) {
          globalThis.closeModal();
          globalThis.showToast("Platba byla přijata a rezervace potvrzena.", "success");
        } else {
          modal.querySelector("#payment-status").textContent =
            "Platba byla zamítnuta. Rezervace zůstává čekající a platbu můžete zkusit znovu.";
          globalThis.showToast("Platba byla zamítnuta. Můžete ji opakovat.", "error");
        }
      } catch (error) {
        globalThis.showToast(error.message, "error");
      }
    });
  });
}

function showEmailPreview(email) {
  globalThis.openModal("Náhled odeslaného e-mailu", `
    <p><strong>Příjemce:</strong> ${escapeHtml(email.to)}</p>
    <p><strong>Předmět:</strong> ${escapeHtml(email.subject)}</p>
    <p><strong>Odesláno:</strong> ${formatDateTime(email.odeslano)}</p>
    <p>${escapeHtml(email.body)}</p>
  `);
}

function showLockSimulator(reservation, pin) {
  const modal = globalThis.openModal("Simulátor chytrého zámku dveří", `
    <p>Pokoj č. ${escapeHtml(getStore().rooms.find((room) => room.id === reservation.pokojId)?.cislo ?? reservation.pokojId)}</p>
    <p>PIN <strong class="pin-code">${escapeHtml(pin.pinKod)}</strong> · ${badge(pin.stav)}</p>
    <p>Platnost ${formatDate(pin.platnostOd.slice(0, 10))} – ${formatDate(pin.platnostDo.slice(0, 10))}</p>
    <form class="lock-form" data-lock-form data-reservation-id="${escapeHtml(reservation.id)}">
      <label class="visually-hidden" for="pin-entry-modal">Zadejte PIN k pokoji</label>
      <input id="pin-entry-modal" name="pinKod" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" placeholder="Šestimístný PIN" value="${escapeHtml(pin.pinKod)}" required>
      <button class="button button--primary" type="submit">Odemknout pokoj</button>
    </form>
    <p class="payment-status" data-lock-result role="status"></p>
  `);
  const form = modal.querySelector("[data-lock-form]");
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const pinKod = new FormData(form).get("pinKod");
    try {
      enterRoomWithPin({ rezervaceId: reservation.id, pinKod });
      globalThis.showToast("Zámek PIN přijal. Pokoj byl odemčen.", "success");
      globalThis.closeModal();
    } catch (error) {
      modal.querySelector("[data-lock-result]").textContent = error.message;
      globalThis.showToast(error.message, "error");
    }
  });
}

function showInvoice(invoice) {
  globalThis.openModal(`Faktura ${escapeHtml(invoice.cislo)}`, `
    <p><strong>Číslo faktury:</strong> ${escapeHtml(invoice.cislo)}</p>
    <p><strong>Rezervace:</strong> ${escapeHtml(invoice.rezervaceId)}</p>
    <p><strong>Vystaveno:</strong> ${formatDateTime(invoice.vystaveno)}</p>
    <p><strong>Celkem:</strong> ${currencyFormatter.format(invoice.castka)}</p>
    <p>${badge(invoice.stav)}</p>
  `);
}

export function bindGuestView(root, guest) {
  const arrivalInput = root.querySelector("#arrival-date");
  const departureInput = root.querySelector("#departure-date");
  const roomList = root.querySelector("#available-room-list");

  const refreshRooms = (selectedId = "") => {
    root.querySelector('[data-date-display="arrival-date"]').textContent =
      arrivalInput.value ? formatDateCs(arrivalInput.value) : "Vyberte datum";
    root.querySelector('[data-date-display="departure-date"]').textContent =
      departureInput.value ? formatDateCs(departureInput.value) : "Vyberte datum";
    arrivalInput.setCustomValidity(arrivalInput.value ? "" : "Vyberte datum příjezdu.");
    departureInput.setCustomValidity(departureInput.value ? "" : "Vyberte datum odjezdu.");
    if (arrivalInput.value && departureInput.value && departureInput.value <= arrivalInput.value) {
      departureInput.setCustomValidity("Datum odjezdu musí být pozdější než datum příjezdu.");
    }
    if (!arrivalInput.value || !departureInput.value) {
      roomList.innerHTML = "";
      root.querySelector("#availability-message").textContent = "Vyberte datum příjezdu a odjezdu.";
      return;
    }
    renderRoomOptions(arrivalInput.value, departureInput.value, selectedId);
  };

  refreshRooms();
  arrivalInput.addEventListener("input", () => refreshRooms());
  departureInput.addEventListener("input", () => refreshRooms());
  arrivalInput.addEventListener("change", () => refreshRooms());
  departureInput.addEventListener("change", () => refreshRooms());
  roomList.addEventListener("change", (event) => {
    if (event.target.matches('input[name="pokojId"]')) {
      const room = getStore().rooms.find((candidate) => candidate.id === event.target.value);
      const countInput = root.querySelector("#guest-count");
      if (room && countInput) {
        countInput.max = String(room.kapacita);
        if (Number(countInput.value) > room.kapacita) countInput.value = String(room.kapacita);
      }
    }
  });

  root.querySelector("#reservation-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    try {
      const reservation = createReservation({
        hostId: guest.id,
        pokojId: formData.get("pokojId"),
        datumPrijezdu: formData.get("datumPrijezdu"),
        datumOdjezdu: formData.get("datumOdjezdu"),
        hostData: { pocetOsob: Number(formData.get("pocetOsob")) },
      });
      globalThis.showToast("Rezervace byla vytvořena. Nyní můžete zaplatit.", "success");
      showPaymentDialog(reservation);
    } catch (error) {
      globalThis.showToast(error.message, "error");
    }
  });

  root.querySelectorAll('[data-action="pay"]').forEach((button) => {
    button.addEventListener("click", () => {
      const reservation = getStore().reservations.find((item) => item.id === button.dataset.reservationId);
      if (reservation) showPaymentDialog(reservation);
    });
  });

  root.querySelectorAll('[data-action="online-checkin"]').forEach((button) => {
    button.addEventListener("click", () => {
      try {
        completeOnlineCheckIn(button.dataset.reservationId);
        const email = getStore().sentEmails
          .filter((item) => item.to === guest.email && item.type === "PIN")
          .sort((left, right) => new Date(right.odeslano) - new Date(left.odeslano))[0];
        globalThis.showToast("Online check-in je dokončen a PIN byl odeslán e-mailem.", "success");
        if (email) showEmailPreview(email);
      } catch (error) {
        globalThis.showToast(error.message, "error");
      }
    });
  });

  root.querySelectorAll('[data-action="checkout"]').forEach((button) => {
    button.addEventListener("click", () => {
      try {
        const result = executeCheckout(button.dataset.reservationId);
        globalThis.showToast("Check-out je dokončen. Pokoj byl předán do úklidu.", "success");
        showInvoice(result.invoice);
      } catch (error) {
        globalThis.showToast(error.message, "error");
      }
    });
  });

  root.querySelectorAll('[data-action="open-lock"]').forEach((button) => {
    button.addEventListener("click", () => {
      const reservation = getStore().reservations.find((item) => item.id === button.dataset.reservationId);
      const pin = reservation && pinForReservation(reservation.id);
      if (reservation && pin) showLockSimulator(reservation, pin);
    });
  });

  root.querySelectorAll('[data-action="show-invoice"]').forEach((button) => {
    button.addEventListener("click", () => {
      const invoice = getStore().invoices.find((item) => item.id === button.dataset.invoiceId);
      if (invoice) showInvoice(invoice);
    });
  });
}
