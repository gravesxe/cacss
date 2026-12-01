/**
 * The Cat Matchmaker: enquiry form → email to the owner.
 *
 * The "Find a sitter" form on cat-owners.html posts here. This script checks
 * the enquiry and emails it to the owner from the Google account that
 * deploys the script. Replying to the email replies to the client.
 *
 * Set up
 * 1. Signed in to the Google account the emails should come from, go to
 *    https://script.google.com and create a new project.
 * 2. Replace the contents of Code.gs with this file and save.
 * 3. Choose testEnquiry in the function menu and press Run. Google asks you
 *    to allow the script to send email as you. A test email should arrive.
 * 4. Deploy → New deployment → type "Web app".
 *      Execute as:     Me
 *      Who has access: Anyone
 *    Deploy, then copy the web app URL (it ends in /exec).
 * 5. In cat-owners.html, put that URL in the enquiry form's action
 *    attribute, replacing the URL that is there.
 *
 * After editing this script, use Deploy → Manage deployments → Edit →
 * Version: New version, so the URL stays the same.
 *
 * A personal Gmail account can send about 100 emails a day this way.
 */

const OWNER_EMAIL = "catsandkittenssitter@gmail.com";
const SENDER_NAME = "The Cat Matchmaker";

const VISIT_LENGTHS = {
  standard: "Standard, 20 to 25 minutes",
  extended: "Extended, 40 to 45 minutes",
};

const TIME_SLOTS = {
  morning: "Morning",
  afternoon: "Afternoon",
  evening: "Evening",
  no_preference: "No preference",
};

/** Receives the form. Replies with JSON for the site's script, or a page without JavaScript. */
function doPost(e) {
  const params = (e && e.parameter) || {};
  const wantsJson = params.reply === "json";

  try {
    // Bots fill in the hidden "website" field. Pretend it worked.
    if (clean_(params.website)) return reply_(wantsJson, true);

    const enquiry = readEnquiry_(e);
    sendEnquiry_(enquiry);
    return reply_(wantsJson, true);
  } catch (error) {
    console.error(error);
    const message = error instanceof EnquiryError ? error.message : "The enquiry could not be sent.";
    return reply_(wantsJson, false, message);
  }
}

/** Run this from the editor to authorise the script and send a test email. */
function testEnquiry() {
  sendEnquiry_({
    fullName: "Test Person",
    email: OWNER_EMAIL,
    phone: "07123 456789",
    postcode: "NW1 6XE",
    cats: 2,
    visitsPerDay: 1,
    startDate: "2027-01-10",
    endDate: "2027-01-14",
    visitLength: VISIT_LENGTHS.standard,
    timeSlots: [TIME_SLOTS.morning, TIME_SLOTS.evening],
    message: "This is a test enquiry sent from the Apps Script editor.",
    source: "Test",
  });
}

/* ---------- Reading and checking the form ---------- */

class EnquiryError extends Error {}

/** Checks every field again, since anyone can post to this URL directly. */
function readEnquiry_(e) {
  const p = e.parameter;
  const fail = (message) => {
    throw new EnquiryError(message);
  };

  const fullName = clean_(p.full_name, 100);
  if (!/\S\s+\S/.test(fullName)) fail("Enter your first and last name.");

  const email = clean_(p.email, 254).replace(/\s+/g, "");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail("Enter a valid email address.");

  const phoneDigits = clean_(p.phone).replace(/\D+/g, "");
  if (!/^0\d{10}$/.test(phoneDigits)) fail("Enter your full phone number, 11 digits starting with 0.");
  const phone = `${phoneDigits.slice(0, 5)} ${phoneDigits.slice(5)}`;

  const postcodeRaw = clean_(p.postcode).toUpperCase().replace(/\s+/g, "");
  if (!/^[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/.test(postcodeRaw)) fail("Enter your full postcode.");
  const postcode = `${postcodeRaw.slice(0, -3)} ${postcodeRaw.slice(-3)}`;

  const cats = wholeNumber_(p.cats, 1, 99) || fail("Enter how many cats you have, from 1 to 99.");
  const visitsPerDay = wholeNumber_(p.visits_per_day, 1, 3) || fail("Enter 1 to 3 visits a day.");

  const startDate = clean_(p.start_date);
  const endDate = clean_(p.end_date);
  if (!isDate_(startDate)) fail("Choose a start date.");
  if (!isDate_(endDate)) fail("Choose an end date.");
  if (startDate <= today_()) fail("Choose a start date from tomorrow onwards.");
  if (endDate <= startDate) fail("Choose an end date after the start date.");

  const visitLength = VISIT_LENGTHS[p.visit_length] || fail("Choose a visit length.");

  const timeSlots = (e.parameters.time_slots || []).map((slot) => TIME_SLOTS[slot]).filter(Boolean);
  if (!timeSlots.length) fail("Choose at least one visit time, or No preference.");

  const message = clean_(p.message, 3000);
  const source = clean_(p.source, 200) || fail("Tell us how you heard about us.");

  return {
    fullName,
    email,
    phone,
    postcode,
    cats,
    visitsPerDay,
    startDate,
    endDate,
    visitLength,
    timeSlots,
    message,
    source,
  };
}

function clean_(value, maxLength) {
  const text = String(value || "").trim();
  return maxLength ? text.slice(0, maxLength) : text;
}

function wholeNumber_(value, min, max) {
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max ? number : 0;
}

/** A real yyyy-mm-dd date. ("2027-02-31" is rejected, not rolled over to March.) */
function isDate_(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !isNaN(date) && date.toISOString().slice(0, 10) === value;
}

/** Today's date in the UK as yyyy-mm-dd, comparable with the form's dates. */
function today_() {
  return Utilities.formatDate(new Date(), "Europe/London", "yyyy-MM-dd");
}

/** "2027-01-10" → "Sunday 10 January 2027" */
function formatDate_(value) {
  return Utilities.formatDate(new Date(`${value}T00:00:00Z`), "UTC", "EEEE d MMMM yyyy");
}

/** Number of days the sitting covers, counting both the first and last day. */
function dayCount_(start, end) {
  const ms = new Date(`${end}T00:00:00Z`) - new Date(`${start}T00:00:00Z`);
  return Math.round(ms / 86400000) + 1;
}

/* ---------- Email ---------- */

function sendEnquiry_(enquiry) {
  const days = dayCount_(enquiry.startDate, enquiry.endDate);
  const rows = [
    ["Name", enquiry.fullName],
    ["Email", enquiry.email],
    ["Phone", enquiry.phone],
    ["Postcode", enquiry.postcode],
    ["Cats", String(enquiry.cats)],
    ["Visits per day", String(enquiry.visitsPerDay)],
    ["Dates", `${formatDate_(enquiry.startDate)} to ${formatDate_(enquiry.endDate)} (${days} days)`],
    ["Visit length", enquiry.visitLength],
    ["Visit times", enquiry.timeSlots.join(", ")],
    ["About their cat", enquiry.message || "Nothing added"],
    ["Heard about us", enquiry.source],
  ];

  const subject = `New sitter enquiry: ${enquiry.fullName}, ${enquiry.postcode}, from ${formatDate_(enquiry.startDate)}`;

  const body = [
    "A new enquiry came in through The Cat Matchmaker.",
    "",
    ...rows.map(([label, value]) => `${label}: ${value}`),
    "",
    "Reply to this email to answer the client.",
  ].join("\n");

  const htmlRows = rows
    .map(
      ([label, value]) =>
        `<tr><th style="text-align:left;vertical-align:top;padding:6px 16px 6px 0;color:#555;font-weight:600;white-space:nowrap">${escapeHtml_(label)}</th>` +
        `<td style="padding:6px 0;white-space:pre-wrap">${escapeHtml_(value)}</td></tr>`,
    )
    .join("");

  const htmlBody =
    `<div style="font-family:Arial,sans-serif;font-size:15px;color:#1f1a17;line-height:1.5">` +
    `<p>A new enquiry came in through The Cat Matchmaker.</p>` +
    `<table style="border-collapse:collapse">${htmlRows}</table>` +
    `<p style="color:#555">Reply to this email to answer the client.</p>` +
    `</div>`;

  MailApp.sendEmail({
    to: OWNER_EMAIL,
    replyTo: enquiry.email,
    name: SENDER_NAME,
    subject,
    body,
    htmlBody,
  });
}

function escapeHtml_(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* ---------- Replies ---------- */

function reply_(wantsJson, ok, error) {
  if (wantsJson) {
    return ContentService.createTextOutput(JSON.stringify(ok ? { ok } : { ok, error })).setMimeType(
      ContentService.MimeType.JSON,
    );
  }

  // The form was sent without JavaScript: show a plain page instead.
  const heading = ok ? "Thank you" : "Sorry, your enquiry didn't send";
  const text = ok
    ? "Your enquiry has reached me personally, and I'll be in touch shortly."
    : `${escapeHtml_(error)} Please go back and try again, or email ${OWNER_EMAIL}.`;

  return HtmlService.createHtmlOutput(
    `<div style="font-family:Arial,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem;color:#1f1a17">` +
      `<h1 style="font-family:Georgia,serif;font-weight:400;color:#7a1c1c">${heading}</h1>` +
      `<p>${text}</p></div>`,
  ).setTitle(heading);
}
