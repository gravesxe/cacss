/**
 * The Cat Matchmaker: sitter application form → email to the owner.
 *
 * The 17-question form on apply.html posts here as JSON, with the proof of ID
 * and CV base64-encoded. This script checks every answer again, emails the
 * application (files attached) to the owner, and keeps the files in a private
 * Google Drive folder that empties itself after RETENTION_DAYS.
 *
 * Set up (about five minutes)
 * 1. Signed in to the Google account the emails should come from, go to
 *    https://script.google.com and create a NEW project. Keep it separate
 *    from the original Cats and Kittens Sitter form, so that form keeps
 *    working while you test this one.
 * 2. Replace the contents of Code.gs with this file and save.
 * 3. Choose testApplication in the function menu and press Run. Google asks
 *    to send email as you and to use your Drive. Allow both. A test
 *    application with two small attached files should arrive.
 * 4. Choose installCleanup and press Run once. It deletes stored files
 *    older than RETENTION_DAYS every night.
 * 5. Deploy → New deployment → type "Web app".
 *      Execute as:     Me
 *      Who has access: Anyone
 *    Deploy, then copy the web app URL (it ends in /exec).
 * 6. In apply.html, put that URL in the form's action attribute.
 *
 * After editing this script, use Deploy → Manage deployments → Edit →
 * Version: New version, so the URL stays the same.
 *
 * Replies are JSON: { status: "success" } or { status: "error", message }.
 * The message is only ever a plain explanation of what to fix.
 */

const OWNER_EMAIL = "catsandkittenssitter@gmail.com";
const SENDER_NAME = "The Cat Matchmaker";
const DRIVE_FOLDER_NAME = "The Cat Matchmaker Applications";
const TIME_ZONE = "Europe/London";

/** Stored ID and CV files are moved to the bin after this many days. Emails are not touched. */
const RETENTION_DAYS = 180;

/** Largest file accepted, matching the limit on apply.html. */
const MAX_FILE_BYTES = 10 * 1024 * 1024;

const FILE_RULES = {
  proof_of_id: { label: "proof of ID", prefix: "ID", extensions: ["pdf", "jpg", "jpeg", "png", "webp"] },
  cv_file: { label: "CV", prefix: "CV", extensions: ["pdf", "doc", "docx", "odt", "rtf", "txt", "pages"] },
  supporting_files: { label: "supporting document", prefix: "Supporting", extensions: ["pdf", "doc", "docx", "odt", "rtf", "txt", "pages"] },
};

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const SLOTS = ["Morning", "Afternoon", "Evening"];
const AVAILABILITY = DAYS.flatMap((day) => SLOTS.map((slot) => `${day}-${slot}`));

/* ---------- Entry points ---------- */

function doPost(e) {
  try {
    const data = readJson_(e);

    // Bots fill in the hidden "website" field. Pretend it worked.
    if (clean_(data.website)) return reply_({ status: "success" });

    const application = readApplication_(data);
    sendApplication_(application);
    return reply_({ status: "success" });
  } catch (error) {
    // Rejected answers are expected. Only log what went wrong unexpectedly.
    if (!(error instanceof ApplicationError)) console.error(error);
    const message =
      error instanceof ApplicationError
        ? error.message
        : "The application could not be sent. Please try again, or email " + OWNER_EMAIL + ".";
    return reply_({ status: "error", message });
  }
}

/** Run from the editor to authorise the script and send a test application. */
function testApplication() {
  const tiny = (name, type, text) => ({ name, type, base64: Utilities.base64Encode(text) });
  const inAMonth = new Date(Date.now() + 30 * 86400000);

  const application = readApplication_({
    full_name: "Test Applicant",
    phone: "07123 456789",
    email: OWNER_EMAIL,
    date_of_birth: "01/01/1990",
    address_line_1: "12 High Street",
    address_line_2: "",
    town_city: "London",
    postcode: "E14 5DL",
    uk_work_permission: "Yes",
    proof_of_id: tiny("test-id.pdf", "application/pdf", "Test ID file"),
    currently_employed: "No",
    availability: ["Mon-Morning", "Wed-Evening"],
    availability_other: "Weekends by arrangement.",
    start_date_mode: "single",
    available_start_date: Utilities.formatDate(inAMonth, TIME_ZONE, "dd/MM/yyyy"),
    travel_radius_or_areas: "Up to 5 miles",
    cv_file: tiny("test-cv.txt", "text/plain", "Test CV file"),
    cat_experience: "This is a test application sent from the Apps Script editor.",
    dbs_check_consent: "Yes",
    why_join_matchmaker: "Testing the form.",
    reference_1: "Test reference one",
    reference_2: "Test reference two",
    reference_3: "Test reference three",
    final_message: "",
  });
  sendApplication_(application);
}

/** Run once from the editor: deletes stored files older than RETENTION_DAYS every night. */
function installCleanup() {
  ScriptApp.getProjectTriggers()
    .filter((trigger) => trigger.getHandlerFunction() === "cleanUpOldFiles")
    .forEach((trigger) => ScriptApp.deleteTrigger(trigger));
  ScriptApp.newTrigger("cleanUpOldFiles").timeBased().everyDays(1).atHour(3).create();
}

/** Moves each application's folder to the bin once it is older than RETENTION_DAYS. */
function cleanUpOldFiles() {
  const folders = DriveApp.getFoldersByName(DRIVE_FOLDER_NAME);
  if (!folders.hasNext()) return;
  const cutoff = Date.now() - RETENTION_DAYS * 86400000;
  const applications = folders.next().getFolders();
  while (applications.hasNext()) {
    const folder = applications.next();
    if (folder.getDateCreated().getTime() < cutoff) folder.setTrashed(true);
  }
}

/* ---------- Reading and checking the form ---------- */

class ApplicationError extends Error {}

function fail_(message) {
  throw new ApplicationError(message);
}

function readJson_(e) {
  const contents = e && e.postData && e.postData.contents;
  if (!contents) fail_("The form data could not be read.");
  try {
    const data = JSON.parse(contents);
    if (!data || typeof data !== "object") throw new Error("Not an object");
    return data;
  } catch (error) {
    return fail_("The form data could not be read.");
  }
}

/** Checks every answer again, since anyone can post to this URL directly. */
function readApplication_(d) {
  // 1. Name: at least two words, each longer than one letter
  const fullName = clean_(d.full_name, 100);
  const words = fullName.split(/\s+/).filter(Boolean);
  if (words.length < 2 || words.some((word) => word.length < 2)) fail_("Enter your full name, first and last.");

  // 2. Phone: UK "07123 456789", or another country's code then 4 to 14 digits
  const phone = readPhone_(clean_(d.phone, 30));

  // 3. Email
  const email = clean_(d.email, 254).replace(/\s+/g, "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) fail_("Enter a valid email address.");

  // 4. Date of birth: a real date, 18 or over
  const born = parseUkDate_(clean_(d.date_of_birth)) || fail_("Enter your date of birth as DD/MM/YYYY.");
  if (ageOn_(born, today_()) < 18) fail_("You must be 18 or over to apply.");

  // 5. Address
  const address1 = clean_(d.address_line_1, 120) || fail_("Enter the first line of your address.");
  const address2 = clean_(d.address_line_2, 120);
  const town = clean_(d.town_city, 80) || fail_("Enter your town or city.");
  const postcodeRaw = clean_(d.postcode).toUpperCase().replace(/\s+/g, "");
  if (!/^[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/.test(postcodeRaw)) fail_("Enter your full UK postcode.");
  const postcode = `${postcodeRaw.slice(0, -3)} ${postcodeRaw.slice(-3)}`;

  // 6. Permission to work in the UK
  if (d.uk_work_permission !== "Yes") fail_("You need permission to work in the UK to join.");

  // 7. Proof of ID
  const proofOfId = readFile_(d.proof_of_id, FILE_RULES.proof_of_id, fullName);

  // 8. Currently employed
  const employed = oneOf_(d.currently_employed, ["Yes", "No"]) || fail_("Say whether you are currently employed.");

  // 9. Availability: at least one slot, or a description
  const slots = (Array.isArray(d.availability) ? d.availability : []).filter((slot) => AVAILABILITY.includes(slot));
  const availabilityOther = clean_(d.availability_other, 2000);
  if (!slots.length && !availabilityOther) fail_("Tick at least one availability slot, or describe your availability.");

  // 10. Start date: after today. In range mode, the end comes after the start.
  const isRange = d.start_date_mode === "range";
  const startDate = parseUkDate_(clean_(d.available_start_date)) || fail_("Enter your earliest start date as DD/MM/YYYY.");
  if (startDate <= today_()) fail_("Enter a start date after today.");
  let endDate = null;
  if (isRange) {
    endDate = parseUkDate_(clean_(d.available_end_date)) || fail_("Enter your latest start date as DD/MM/YYYY.");
    if (endDate <= startDate) fail_("Enter a latest start date after your earliest one.");
  }

  // 11. Travel radius or areas
  const travel = clean_(d.travel_radius_or_areas, 200) || fail_("Enter how far you can travel, or the areas you cover.");

  // 12. CV
  const cv = readFile_(d.cv_file, FILE_RULES.cv_file, fullName);
  // Optional supporting documents (such as a cover letter), up to 3
  const supporting = Array.isArray(d.supporting_files) ? d.supporting_files : [];
  if (supporting.length > 3) fail_("Attach no more than 3 supporting documents.");
  const supportingBlobs = supporting.map((file) => readFile_(file, FILE_RULES.supporting_files, fullName));

  // 13. Experience
  const experience = clean_(d.cat_experience, 5000) || fail_("Tell us about your experience with cats.");

  // 14. Basic DBS check
  if (d.dbs_check_consent !== "Yes") fail_("You need to agree to a basic DBS check to join.");

  // 15. Motivation
  const motivation = clean_(d.why_join_matchmaker, 5000) || fail_("Tell us why you'd like to join.");

  // 16. References: all three
  const references = ["reference_1", "reference_2", "reference_3"].map(
    (key, i) => clean_(d[key], 300) || fail_(`Enter reference ${i + 1}.`),
  );

  // 17. Final message (optional)
  const finalMessage = clean_(d.final_message, 3000);

  return {
    fullName,
    phone,
    email,
    dateOfBirth: Utilities.formatDate(born, "UTC", "d MMMM yyyy"),
    address: [address1, address2, town, postcode].filter(Boolean),
    employed,
    availability: slots.length ? slots.map((slot) => slot.replace("-", " ")).join(", ") : "No slots ticked",
    availabilityOther,
    startDates: endDate ? `${formatDate_(startDate)} to ${formatDate_(endDate)}` : formatDate_(startDate),
    travel,
    experience,
    motivation,
    references,
    finalMessage,
    files: [proofOfId, cv, ...supportingBlobs],
  };
}

function readPhone_(value) {
  if (value.startsWith("+")) {
    const match = /^\+(\d{1,4})\s+([\d ]+)$/.exec(value);
    const digits = match ? match[2].replace(/\D+/g, "") : "";
    if (!match || digits.length < 4 || digits.length > 14) fail_("Enter your phone number without the country code, 4 to 14 digits.");
    return `+${match[1]} ${match[2].trim().replace(/\s+/g, " ")}`;
  }
  const digits = value.replace(/\D+/g, "");
  if (!/^0\d{10}$/.test(digits)) fail_("Enter your full phone number, 11 digits starting with 0.");
  return `${digits.slice(0, 5)} ${digits.slice(5)}`;
}

/** A base64 file as a named blob, after checking its type and size. */
function readFile_(file, rule, fullName) {
  if (!file || typeof file !== "object" || !file.base64 || !file.name) fail_(`Attach your ${rule.label}.`);

  const extension = String(file.name).split(".").pop().toLowerCase();
  if (!rule.extensions.includes(extension)) {
    fail_(`Your ${rule.label} must be one of: ${rule.extensions.join(", ").toUpperCase()}.`);
  }

  let bytes;
  try {
    bytes = Utilities.base64Decode(String(file.base64));
  } catch (error) {
    fail_(`Your ${rule.label} could not be read. Please attach it again.`);
  }
  if (!bytes.length) fail_(`Your ${rule.label} is empty.`);
  if (bytes.length > MAX_FILE_BYTES) fail_(`Your ${rule.label} must be under 10 MB.`);

  const safeName = fullName.replace(/[^A-Za-z0-9]+/g, "_");
  const safeFile = String(file.name).replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80);
  const type = /^[\w.+-]+\/[\w.+-]+$/.test(file.type || "") ? file.type : "application/octet-stream";
  return Utilities.newBlob(bytes, type, `${rule.prefix}_${safeName}_${safeFile}`);
}

function clean_(value, maxLength) {
  const text = typeof value === "string" ? value.trim().replace(/[ \t]+/g, " ") : "";
  return maxLength ? text.slice(0, maxLength) : text;
}

function oneOf_(value, options) {
  return options.includes(value) ? value : "";
}

/** "31/12/1990" → Date at midnight UTC, or null if it isn't a real date. */
function parseUkDate_(value) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  if (!match) return null;
  const [day, month, year] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const real = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return real && year >= 1900 ? date : null;
}

/** Today in the UK, at midnight UTC, comparable with parseUkDate_. */
function today_() {
  const [year, month, day] = Utilities.formatDate(new Date(), TIME_ZONE, "yyyy-MM-dd").split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function ageOn_(born, on) {
  let age = on.getUTCFullYear() - born.getUTCFullYear();
  const beforeBirthday =
    on.getUTCMonth() < born.getUTCMonth() ||
    (on.getUTCMonth() === born.getUTCMonth() && on.getUTCDate() < born.getUTCDate());
  return beforeBirthday ? age - 1 : age;
}

/** Date → "Sunday 10 January 2027" */
function formatDate_(date) {
  return Utilities.formatDate(date, "UTC", "EEEE d MMMM yyyy");
}

/* ---------- Storing files and sending the email ---------- */

/** Saves the files in their own folder for this application. Email still goes out if Drive fails. */
function storeFiles_(application) {
  try {
    const folders = DriveApp.getFoldersByName(DRIVE_FOLDER_NAME);
    const root = folders.hasNext() ? folders.next() : DriveApp.createFolder(DRIVE_FOLDER_NAME);
    const stamp = Utilities.formatDate(new Date(), TIME_ZONE, "yyyy-MM-dd HH.mm");
    const folder = root.createFolder(`${stamp} ${application.fullName}`);
    application.files.forEach((blob) => folder.createFile(blob));
    return folder.getUrl();
  } catch (error) {
    console.error("Drive storage failed:", error);
    return "";
  }
}

function sendApplication_(application) {
  const folderUrl = storeFiles_(application);
  const firstName = application.fullName.split(/\s+/)[0];
  const town = application.address[application.address.length - 2] || "";
  const postcode = application.address[application.address.length - 1];
  const received = Utilities.formatDate(new Date(), TIME_ZONE, "EEEE d MMMM yyyy 'at' HH:mm");

  const subject = `You have a new cat sitter applying: ${application.fullName}, ${postcode}`;

  /* Plain-text version, for mail apps that don't show HTML */
  const body = [
    `You have a new cat sitter applying to join The Cat Matchmaker: ${application.fullName}`,
    `Received ${received}`,
    "",
    "CONTACT",
    `Phone: ${application.phone}`,
    `Email: ${application.email}`,
    `Date of birth: ${application.dateOfBirth}`,
    `Address: ${application.address.join(", ")}`,
    "",
    "ELIGIBILITY AND AVAILABILITY",
    "UK work permission: Yes",
    "Basic DBS check: Agreed",
    `Currently employed: ${application.employed}`,
    `Available to start: ${application.startDates}`,
    `Weekly slots: ${application.availability}`,
    `Other availability: ${application.availabilityOther || "Nothing added"}`,
    `Travel radius or areas: ${application.travel}`,
    "",
    "EXPERIENCE WITH CATS",
    application.experience,
    "",
    "WHY THE CAT MATCHMAKER",
    application.motivation,
    "",
    "REFERENCES",
    ...application.references.map((reference, i) => `${i + 1}. ${reference}`),
    "",
    "FINAL MESSAGE",
    application.finalMessage || "Nothing added",
    "",
    "FILES",
    ...application.files.map((blob) => `Attached: ${blob.getName()}`),
    folderUrl ? `Stored in Drive (deleted after ${RETENTION_DAYS} days): ${folderUrl}` : "Not stored in Drive, see the attachments.",
    "",
    `Reply to this email to answer ${firstName} directly. Next steps: interview, reference checks, and a basic DBS check.`,
  ].join("\n");

  /* HTML version: tables and inline styles, so it holds up in Gmail and Outlook */
  const C = {
    page: "#f7f4ee",
    card: "#ffffff",
    line: "#efe9df",
    ink: "#1f1b16",
    muted: "#6f665a",
    maroon: "#7a1c1c",
    maroonSoft: "#f0d5cf",
    quote: "#fdfbf7",
    green: "#237a42",
    greenSoft: "#d3ead9",
  };
  const FONT = "Arial,Helvetica,sans-serif";
  const SERIF = "Georgia,'Times New Roman',serif";

  const text_ = (value) => escapeHtml_(value).replace(/\n/g, "<br>");

  const button_ = (href, label, primary) =>
    `<td style="padding:0 8px 8px 0"><a href="${escapeHtml_(href)}" style="display:inline-block;padding:10px 18px;border-radius:8px;` +
    `font-family:${FONT};font-size:14px;font-weight:bold;text-decoration:none;` +
    (primary
      ? `background:${C.maroon};color:#ffffff;border:1px solid ${C.maroon}`
      : `background:#ffffff;color:${C.maroon};border:1px solid ${C.maroonSoft}`) +
    `">${escapeHtml_(label)}</a></td>`;

  const pill_ = (label) =>
    `<span style="display:inline-block;margin:0 6px 6px 0;padding:4px 12px;border-radius:999px;background:${C.greenSoft};` +
    `color:${C.green};font-family:${FONT};font-size:13px;font-weight:bold">${escapeHtml_(label)}</span>`;

  const row_ = (label, value) =>
    `<tr><td style="padding:8px 16px 8px 0;width:38%;vertical-align:top;font-family:${FONT};font-size:14px;color:${C.muted}">${escapeHtml_(label)}</td>` +
    `<td style="padding:8px 0;vertical-align:top;font-family:${FONT};font-size:15px;color:${C.ink}">${value}</td></tr>`;

  const rows_ = (rows) =>
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${rows.join("")}</table>`;

  const quote_ = (value) =>
    `<div style="margin:4px 0 0;padding:12px 16px;background:${C.quote};border-left:3px solid ${C.maroon};` +
    `font-family:${FONT};font-size:15px;line-height:1.6;color:${C.ink}">${text_(value)}</div>`;

  const section_ = (title, inner) =>
    `<tr><td style="padding:24px 32px 0">` +
    `<h2 style="margin:0 0 8px;padding-bottom:8px;border-bottom:1px solid ${C.line};font-family:${SERIF};font-size:19px;font-weight:normal;color:${C.maroon}">${escapeHtml_(title)}</h2>` +
    inner +
    `</td></tr>`;

  const phoneHref = "tel:" + application.phone.replace(/[^\d+]/g, "");
  const replyHref =
    "mailto:" + application.email + "?subject=" + encodeURIComponent("Your application to The Cat Matchmaker");

  const buttons = [
    button_(replyHref, `Email ${firstName}`, true),
    button_(phoneHref, `Call ${application.phone}`, false),
    folderUrl ? button_(folderUrl, "Open files in Drive", false) : "",
  ].join("");

  const htmlBody =
    `<div style="margin:0;padding:0;background:${C.page}">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.page}"><tr><td align="center" style="padding:32px 12px">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:${C.card};border:1px solid ${C.line};border-radius:14px;overflow:hidden">` +
    // Header
    `<tr><td style="padding:28px 32px;background:${C.maroon}">` +
    `<p style="margin:0 0 6px;font-family:${FONT};font-size:13px;color:${C.maroonSoft}">The Cat Matchmaker · New cat sitter applying</p>` +
    `<h1 style="margin:0;font-family:${SERIF};font-size:28px;font-weight:normal;line-height:1.2;color:#ffffff">${escapeHtml_(application.fullName)}</h1>` +
    `<p style="margin:8px 0 0;font-family:${FONT};font-size:14px;color:${C.maroonSoft}">${escapeHtml_([town, postcode].filter(Boolean).join(", "))} · Received ${escapeHtml_(received)}</p>` +
    `</td></tr>` +
    // What this is
    `<tr><td style="padding:24px 32px 0">` +
    `<p style="margin:0;font-family:${FONT};font-size:15px;line-height:1.6;color:${C.ink}">` +
    `${escapeHtml_(firstName)} would like to join The Cat Matchmaker as a cat sitter. Their answers are below, with their proof of ID and CV attached. ` +
    `If they look like a good fit, the next steps are an interview, reference checks, and a basic DBS check.</p>` +
    `</td></tr>` +
    // Actions and checks
    `<tr><td style="padding:24px 32px 0">` +
    `<table role="presentation" cellpadding="0" cellspacing="0"><tr>${buttons}</tr></table>` +
    `<div style="margin-top:8px">${pill_("UK work permission")}${pill_("Agrees to DBS check")}${pill_("3 references")}${pill_("ID and CV attached")}</div>` +
    `</td></tr>` +
    section_(
      "Contact",
      rows_([
        row_("Phone", `<a href="${escapeHtml_(phoneHref)}" style="color:${C.maroon}">${escapeHtml_(application.phone)}</a>`),
        row_("Email", `<a href="mailto:${escapeHtml_(application.email)}" style="color:${C.maroon}">${escapeHtml_(application.email)}</a>`),
        row_("Date of birth", escapeHtml_(application.dateOfBirth)),
        row_("Address", text_(application.address.join("\n"))),
      ]),
    ) +
    section_(
      "Availability",
      rows_([
        row_("Available to start", escapeHtml_(application.startDates)),
        row_("Weekly slots", escapeHtml_(application.availability)),
        row_("Other availability", application.availabilityOther ? text_(application.availabilityOther) : `<span style="color:${C.muted}">Nothing added</span>`),
        row_("Travel radius or areas", escapeHtml_(application.travel)),
        row_("Currently employed", escapeHtml_(application.employed)),
      ]),
    ) +
    section_("Experience with cats", quote_(application.experience)) +
    section_("Why The Cat Matchmaker", quote_(application.motivation)) +
    section_("References", rows_(application.references.map((reference, i) => row_(`Reference ${i + 1}`, text_(reference))))) +
    section_(
      "Final message",
      application.finalMessage
        ? quote_(application.finalMessage)
        : `<p style="margin:4px 0 0;font-family:${FONT};font-size:15px;color:${C.muted}">Nothing added</p>`,
    ) +
    section_(
      "Files",
      rows_([
        row_("Attached to this email", text_(application.files.map((blob) => blob.getName()).join("\n"))),
        row_(
          "Stored in Drive",
          folderUrl
            ? `<a href="${escapeHtml_(folderUrl)}" style="color:${C.maroon}">Open the folder</a><br><span style="font-size:13px;color:${C.muted}">Deleted automatically after ${RETENTION_DAYS} days</span>`
            : `<span style="color:${C.muted}">Not stored, see the attachments</span>`,
        ),
      ]),
    ) +
    // Footer
    `<tr><td style="padding:28px 32px 32px">` +
    `<p style="margin:0;padding-top:16px;border-top:1px solid ${C.line};font-family:${FONT};font-size:13px;line-height:1.5;color:${C.muted}">` +
    `Sent from the cat sitter application form on The Cat Matchmaker. Reply to this email to answer ${escapeHtml_(firstName)} directly.</p>` +
    `</td></tr>` +
    `</table></td></tr></table></div>`;

  MailApp.sendEmail({
    to: OWNER_EMAIL,
    replyTo: application.email,
    name: SENDER_NAME,
    subject,
    body,
    htmlBody,
    attachments: application.files,
  });
}

function escapeHtml_(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function reply_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(ContentService.MimeType.JSON);
}
