// The setup call, booked on the thank-you page (owner, 2026-12-17: pick a time and confirm, no form to fill in again).
// The founder's GoHighLevel calendar "Setup Call - Outbound" (since 2026-12-26) gives its open times; the chosen one is booked for the
// buyer's contact, the one the Stripe webhook hands off (matched by email or phone), with GoHighLevel's own notifications.
// Used by api/setup-call.mjs and by /api/checkout?health=1.
//
// The Private Integration token (GHL_TOKEN) needs, beside contacts: View Calendars, View Calendar Events and Edit
// Calendar Events (calendars.readonly, calendars/events.readonly, calendars/events.write), and View Contacts for the
// contact's appointments.
import { SETTINGS } from "./config.mjs";
import { ghlCall, failed } from "./ghl.mjs";

const env = (n) => (process.env[n] ? String(process.env[n]).trim() : "");
const CALENDARS = "2021-04-15";   // the API version GoHighLevel's calendar endpoints want
const DAY = 86400000;

export const setupCalendarId = () => env("GHL_SETUP_CALENDAR_ID") || SETTINGS.setupCall.calendarId;

// An IANA time zone the runtime knows (the visitor's browser sends its own), else null
export function timeZone(tz) {
  if (typeof tz !== "string" || !/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(tz) || tz.length > 64) return null;
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return tz; } catch { return null; }
}

// An appointment start as GoHighLevel gives it ("2026-12-18T10:00:00-06:00"): checked, then kept as it is
export const slotTime = (s) => (typeof s === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null);

// The calendar's open times from now on, in the visitor's time zone: [{ date: "2026-12-18", slots: [start, ...] }],
// days in order, each day's times in order, none in the past
export async function openTimes(cfg, { timezone, now = Date.now(), days = SETTINGS.setupCall.daysAhead } = {}) {
  const span = Math.min(31, Math.max(1, days));
  const q = new URLSearchParams({ startDate: String(now), endDate: String(now + span * DAY - 1), timezone });
  const r = await ghlCall(cfg, "GET", `/calendars/${encodeURIComponent(setupCalendarId())}/free-slots?${q}`, undefined, 8000, CALENDARS);
  if (r.status < 200 || r.status >= 300 || !r.data || typeof r.data !== "object") throw Object.assign(failed("free slots", r), { status: r.status });
  return Object.entries(r.data)
    .filter(([date, v]) => /^\d{4}-\d{2}-\d{2}$/.test(date) && v && Array.isArray(v.slots))
    .map(([date, v]) => ({ date, slots: v.slots.map(slotTime).filter((t) => t && Date.parse(t) > now).sort((a, b) => Date.parse(a) - Date.parse(b)) }))
    .filter((d) => d.slots.length)
    .sort((a, b) => a.date.localeCompare(b.date));
}

// The contact's setup call still to come on this calendar, or on the one before it (a call booked there still counts),
// if there is one: { id, startTime } or null. A second tap, a reload or a second tab books nothing more.
export async function bookedCall(cfg, contactId, { now = Date.now() } = {}) {
  const r = await ghlCall(cfg, "GET", `/contacts/${encodeURIComponent(contactId)}/appointments`, undefined, 8000);
  if (r.status < 200 || r.status >= 300) throw Object.assign(failed("contact appointments", r), { status: r.status });
  const events = (r.data && Array.isArray(r.data.events) && r.data.events) || [];
  const calendars = new Set([setupCalendarId(), ...(SETTINGS.setupCall.earlierCalendarIds || [])]);
  const live = events.filter((e) => e && calendars.has(e.calendarId) && !e.deleted
    && !/cancel|invalid|noshow/i.test(String(e.appointmentStatus || e.appoinmentStatus || e.status || ""))
    && Date.parse(e.endTime || e.startTime) > now);
  live.sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime));
  return live[0] ? { id: String(live[0].id), startTime: String(live[0].startTime) } : null;
}

// Books the time for the contact, confirmed, with GoHighLevel's notifications. -> { id, startTime }. A time no longer
// free throws with taken: true.
export async function bookCall(cfg, { contactId, startTime, title }) {
  const body = { calendarId: setupCalendarId(), locationId: cfg.locationId, contactId, startTime, title,
    appointmentStatus: "confirmed", toNotify: true, ignoreFreeSlotValidation: false };
  const r = await ghlCall(cfg, "POST", "/calendars/events/appointments", body, 10000, CALENDARS);
  if (r.status >= 200 && r.status < 300 && r.data && r.data.id) return { id: String(r.data.id), startTime: String(r.data.startTime || startTime) };
  const said = r.data && typeof r.data === "object" ? String(r.data.message || r.data.error || "") : String(r.data || "");
  const taken = r.status === 400 || r.status === 409 || r.status === 422 ? /slot|available|booked|taken/i.test(said) : false;
  throw Object.assign(failed("booking", r), { status: r.status, taken });
}
