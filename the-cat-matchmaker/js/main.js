// The Cat Matchmaker: behaviour shared by every page.
//
// 1. Loads the popover polyfill, only in browsers without popover support.
// 2. Header: shows the section and page links on a second row when they
//    fit, otherwise behind the Menu button. Without this script the Menu button still works.
// 3. Forms: keeps screen readers in step with the visible error messages.
// 4. Enquiry form: tidies phone numbers, postcodes and so on as people type,
//    then sends the enquiry to the Google Apps Script web app named in the
//    form's action, which emails the owner. The script's source is kept
//    outside this repo, in cat-matchmaker-notes/apps-script.
// 5. Sitter application form (apply.html): the same formatting, plus
//    DD/MM/YYYY dates and file uploads, sent as JSON to the Apps Script
//    behind the original Cats and Kittens Sitter application form.

if (!Object.hasOwn(HTMLElement.prototype, "popover")) {
    import("https://unpkg.com/@oddbird/popover-polyfill@0.7.3/dist/popover.min.js");
}

const isPopoverOpen = element => {
    try {
        return element.matches(":popover-open");
    } catch {
        return false; // selector unsupported until the polyfill loads
    }
};

/* ---------- Header navigation ---------- */

function initNav() {
    const header = document.querySelector(".nav-bar");
    const inner = header?.querySelector(".nav-inner");
    const list = header?.querySelector(".nav-panel");
    if (!header || !inner || !list) return;

    let lastWidth = 0;

    const update = () => {
        const width = header.clientWidth;
        const isWide = header.classList.contains("is-wide");

        // While collapsed, only remeasure when the header has grown,
        // otherwise every shrink would flip the layout back and forth.
        if (!isWide && width <= lastWidth) return;
        lastWidth = width;

        const wasOpen = isPopoverOpen(list);

        // Lay the links out inline and see whether the row overflows.
        header.classList.add("is-measuring", "is-wide");
        list.removeAttribute("popover");

        if (inner.scrollWidth > inner.clientWidth) {
            header.classList.remove("is-wide");
            list.setAttribute("popover", "auto");
            if (wasOpen) list.showPopover?.();
        }

        requestAnimationFrame(() => header.classList.remove("is-measuring"));
    };

    const observer = new ResizeObserver(update);
    observer.observe(header);
    observer.observe(list);

    // Frosted glass header once the page has scrolled (see .nav-bar.is-scrolled).
    const updateScrolled = () => header.classList.toggle("is-scrolled", window.scrollY > 0);
    updateScrolled();
    window.addEventListener("scroll", updateScrolled, { passive: true });

    // Close the menu after following a link to a section on the same page.
    list.addEventListener("click", event => {
        if (event.target.closest("a") && isPopoverOpen(list)) list.hidePopover();
    });
}

/* ---------- Forms ---------- */

function initForms() {
    const forms = document.querySelectorAll("form");
    if (!forms.length) return;

    // List a field's error message (the id in data-error) in aria-describedby
    // only while it shows, because hidden text referenced there is still read.
    const linkError = (field, shown) => {
        const errorId = field.dataset.error;
        if (!errorId) return;
        const ids = (field.getAttribute("aria-describedby") || "").split(/\s+/).filter(id => id && id !== errorId);
        if (shown) ids.push(errorId);
        if (ids.length) field.setAttribute("aria-describedby", ids.join(" "));
        else field.removeAttribute("aria-describedby");
    };

    // One polite live region reads out an error when someone leaves a field.
    const announcer = document.createElement("div");
    announcer.setAttribute("aria-live", "polite");
    announcer.className = "util-visually-hidden";
    document.body.append(announcer);
    let announceTimer;

    const announceError = field => {
        const error = document.getElementById(field.dataset.error);
        if (!error) return;
        const label = field.labels?.[0]?.textContent.replace(/\s+/g, " ").trim();
        clearTimeout(announceTimer);
        announcer.textContent = "";
        // Wait until the next focused field has been announced.
        announceTimer = setTimeout(() => {
            announcer.textContent = `${label ? `${label}: ` : ""}${error.textContent.trim()}`;
        }, 500);
    };

    const announced = new WeakSet();

    const syncField = (field, announce = false) => {
        if (!field.matches?.("input, select, textarea")) return;
        // A question someone tried to leave (.is-tried) shows its errors straight away.
        const invalid =
            field.matches(":user-invalid") || (field.matches(":invalid") && Boolean(field.closest(".is-tried")));
        field.setAttribute("aria-invalid", String(invalid));
        linkError(field, invalid);
        if (!invalid) {
            announced.delete(field);
        } else if (announce && !announced.has(field)) {
            announced.add(field);
            announceError(field);
        }
    };

    for (const form of forms) {
        for (const field of form.elements) syncField(field);
    }

    document.addEventListener("blur", event => syncField(event.target, true), true);
    document.addEventListener("change", event => syncField(event.target, true), true);
    document.addEventListener("input", event => syncField(event.target));
    // A failed submit focuses the first invalid field, which reads its error.
    document.addEventListener(
        "invalid",
        event => {
            announced.add(event.target);
            syncField(event.target);
        },
        true,
    );

    for (const form of document.querySelectorAll("form[data-thanks]")) {
        initEnquiryForm(form, syncField);
    }
    for (const form of document.querySelectorAll("form[data-apply-thanks]")) {
        initApplyForm(form, syncField);
    }
}

/* ---------- Enquiry form ---------- */

// Dates as the yyyy-mm-dd strings date inputs use, in local time.
// (toISOString would give yesterday's date just after midnight in summer.)
const toDateValue = date =>
    [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, "0")).join("-");

const addDays = (value, days) => {
    const [year, month, day] = value.split("-").map(Number);
    return toDateValue(new Date(year, month - 1, day + days));
};

// Common email providers, most used first. Typing "@" and a letter fills in
// the first one that starts with it, so "@h" gives "@hotmail.com". The
// suggestion follows what's typed next ("@hotmail.co." gives hotmail.co.uk)
// and is dropped once nothing matches, so other addresses type normally.
// Keep this list the same as the one in the Cats and Kittens Sitter script.js.
const EMAIL_DOMAINS = [
    "gmail.com",
    "googlemail.com",
    "gmx.com",
    "gmx.co.uk",
    "hotmail.com",
    "hotmail.co.uk",
    "outlook.com",
    "live.com",
    "live.co.uk",
    "yahoo.com",
    "yahoo.co.uk",
    "ymail.com",
    "icloud.com",
    "me.com",
    "mac.com",
    "msn.com",
    "aol.com",
    "btinternet.com",
    "sky.com",
    "virginmedia.com",
    "talktalk.net",
    "protonmail.com",
    "proton.me",
    "pm.me",
    "mail.com",
    "zoho.com",
    "fastmail.com",
];

// Cuts a provider's domain typed again after itself back to one copy:
// "jo@gmail.commail.com" and "jo@gmail.com@gmail.com" become "jo@gmail.com".
const fixRepeatedDomain = value => {
    const at = value.indexOf("@");
    if (at === -1) return value;
    const domain = value.slice(at + 1).toLowerCase();
    const known = EMAIL_DOMAINS.find(
        d => domain.length > d.length && domain.startsWith(d) && `@${d}`.endsWith(domain.slice(d.length)),
    );
    return known ? value.slice(0, at + 1 + known.length) : value;
};

// The suggestion last filled in for each email field, so the next key can follow it.
const emailSuggestions = new WeakMap();

const completeEmail = (input, event) => {
    let value = input.value.replace(/\s+/g, "");
    const last = emailSuggestions.get(input);
    emailSuggestions.delete(input);

    if (event?.inputType === "insertText" && event.data) {
        const data = event.data;
        const suggest = (before, typed, domain, extra = "") => {
            value = before + domain;
            emailSuggestions.set(input, { before, typed, domain, extra, value });
        };

        if (last && value === last.value + data) {
            // Typing on from a suggestion: follow it to another provider...
            const { before, domain } = last;
            const typed = last.typed + data;
            const lower = typed.toLowerCase();
            const match = last.extra ? null : EMAIL_DOMAINS.find(d => d.startsWith(lower));

            // ...or, when it's added to the end of the shown address, drop it
            // while it repeats part of it, like the "mail.com" in "gmail.commail.com".
            let extra = null;
            if (last.extra) extra = last.extra + data;
            else if (lower.startsWith(domain)) extra = lower.slice(domain.length);
            else if (data.length > 1 || data === "@") extra = data;

            if (match) suggest(before, typed, match);
            else if (extra !== null && `@${domain}`.includes(extra.toLowerCase())) suggest(before, last.typed, domain, extra);
            else value = extra === null ? before + typed : before + domain + extra;
        } else {
            // The first character after "@".
            const at = value.lastIndexOf("@");
            const match = at !== -1 && value.slice(at + 1) === data && EMAIL_DOMAINS.find(d => d.startsWith(data.toLowerCase()));
            if (match) suggest(value.slice(0, at + 1), data, match);
        }
    }

    value = fixRepeatedDomain(value);
    if (input.value !== value) input.value = value;
};

// Tidies a field's value as someone types, the same way the
// Cats and Kittens Sitter enquiry form does.
const formatters = {
    // UK phone numbers: 11 digits, shown as "07123 456789". +44 becomes 0.
    phone(input) {
        let digits = input.value.replace(/\D+/g, "");
        if (input.value.trim().startsWith("+44")) digits = `0${digits.slice(2)}`;
        digits = digits.slice(0, 11);
        input.value = digits.length > 5 ? `${digits.slice(0, 5)} ${digits.slice(5)}` : digits;
    },

    // Capitals, with one space before the last three characters: "NW1 6XE".
    postcode(input) {
        const raw = input.value.toUpperCase().replace(/\s+/g, "").slice(0, 7);
        input.value = raw.length > 4 ? `${raw.slice(0, -3)} ${raw.slice(-3)}` : raw;
    },

    // Fills in common providers ("@h" gives "@hotmail.com") and undoes a
    // repeated domain (see completeEmail). No spaces allowed.
    email(input, event) {
        completeEmail(input, event);
    },

    // Dates typed as numbers get their slashes added: "01/02/1990".
    ukDate(input) {
        const digits = input.value.replace(/\D+/g, "").slice(0, 8);
        const parts = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean);
        input.value = parts.join("/");
    },

    // Keep whole numbers between the field's min and max.
    number(input) {
        const value = Number.parseInt(input.value, 10);
        if (Number.isNaN(value)) return;
        input.value = String(Math.min(Math.max(value, Number(input.min)), Number(input.max)));
    },
};

function initEnquiryForm(form, syncField) {
    const field = name => form.elements.namedItem(name);
    const startDate = field("start_date");
    const endDate = field("end_date");
    const timeSlots = [...form.querySelectorAll("input[name='time_slots']")];
    const noPreference = timeSlots.find(box => box.value === "no_preference");
    const times = timeSlots.filter(box => box !== noPreference);
    const submitButton = form.querySelector("button[type='submit']");
    const status = form.querySelector(".form-status");

    /* Formatting while typing */

    const formatted = [
        [field("phone"), formatters.phone],
        [field("postcode"), formatters.postcode],
        [field("email"), formatters.email],
        [field("cats"), formatters.number],
        [field("visits_per_day"), formatters.number],
    ];
    for (const [input, format] of formatted) {
        input?.addEventListener("input", event => format(input, event));
    }

    // Trim stray spaces once someone leaves a text field.
    for (const name of ["full_name", "source", "message"]) {
        const input = field(name);
        input?.addEventListener("change", () => {
            input.value = input.value.trim().replace(/[ \t]+/g, " ");
            syncField(input);
        });
    }

    /* Dates: start from tomorrow, end at least a day after the start */

    const updateDates = () => {
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        startDate.min = toDateValue(tomorrow);
        endDate.min = addDays(startDate.value || startDate.min, 1);

        // Clear an end date that the new start date has overtaken.
        if (endDate.value && endDate.value < endDate.min) {
            endDate.value = "";
            syncField(endDate);
        }
    };
    updateDates();
    startDate.addEventListener("change", updateDates);

    /* Visit times: at least one time, or "No preference" */

    const updateTimes = () => {
        const message = timeSlots.some(box => box.checked) ? "" : "Choose at least one time, or No preference.";
        for (const box of timeSlots) {
            box.setCustomValidity(message);
            syncField(box);
        }
    };

    for (const box of times) {
        box.addEventListener("change", () => {
            if (box.checked) noPreference.checked = false;
            // Ticking every time is the same as having no preference.
            if (times.every(time => time.checked)) {
                for (const time of times) time.checked = false;
                noPreference.checked = true;
            }
            updateTimes();
        });
    }
    noPreference.addEventListener("change", () => {
        if (noPreference.checked) for (const time of times) time.checked = false;
        updateTimes();
    });
    updateTimes();

    /* Sending: post to the Google Apps Script web app in the form's action */

    let sending = false;

    // Without JavaScript the form still posts to the same address, and the
    // Apps Script shows its own thank-you page.
    form.addEventListener("submit", async event => {
        event.preventDefault();
        if (sending) return;
        sending = true;

        const buttonText = submitButton.textContent;
        submitButton.disabled = true;
        submitButton.textContent = "Sending…";
        status.textContent = "";

        const body = new URLSearchParams(new FormData(form));
        body.set("reply", "json");

        try {
            const response = await fetch(form.action, {
                method: "POST",
                body,
                signal: AbortSignal.timeout(20000),
            });
            const result = await response.json();
            if (!response.ok || !result.ok) throw new Error(result.error || `HTTP ${response.status}`);

            const thanks = document.getElementById(form.dataset.thanks);
            form.reset();
            updateDates();
            updateTimes();
            form.hidden = true;
            thanks.hidden = false;
            thanks.querySelector("[tabindex='-1']")?.focus();
        } catch (error) {
            console.error("Enquiry not sent:", error);
            status.textContent =
                "Sorry, your enquiry didn't send. Please try again, or email catsandkittenssitter@gmail.com.";
        } finally {
            sending = false;
            submitButton.disabled = false;
            submitButton.textContent = buttonText;
        }
    });
}

/* ---------- Sitter application form ---------- */

// A DD/MM/YYYY string as a local Date, or null if it isn't a real date.
const parseUkDate = value => {
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
    if (!match) return null;
    const [day, month, year] = match.slice(1).map(Number);
    const date = new Date(year, month - 1, day);
    const isReal = date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
    return isReal && year >= 1900 ? date : null;
};

const startOfToday = () => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return today;
};

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_SUPPORTING_FILES = 3;

// A file as { name, type, base64 }, the shape the Apps Script expects.
const readFile = file =>
    new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const result = String(reader.result);
            const extensionTypes = {
                pdf: "application/pdf",
                doc: "application/msword",
                docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                odt: "application/vnd.oasis.opendocument.text",
                rtf: "application/rtf",
                txt: "text/plain",
                pages: "application/vnd.apple.pages",
                jpg: "image/jpeg",
                jpeg: "image/jpeg",
                png: "image/png",
                webp: "image/webp",
            };
            const extension = file.name.split(".").pop().toLowerCase();
            resolve({
                name: file.name,
                type: file.type || extensionTypes[extension] || "application/octet-stream",
                base64: result.slice(result.indexOf("base64,") + 7),
            });
        };
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
    });

function initApplyForm(form, syncField) {
    const field = name => form.elements.namedItem(name);
    const submitButton = form.querySelector("button[type='submit']");
    const status = form.querySelector(".form-status");

    // Sets a field's own message and the visible error text together.
    const setError = (input, message, fallback) => {
        input.setCustomValidity(message);
        const error = document.getElementById(input.dataset.error);
        const text = error?.lastChild;
        if (text?.nodeType === Node.TEXT_NODE) text.textContent = message ? message.replace(/\.$/, "") : fallback;
        syncField(input);
    };

    /* Formatting while typing */

    const formatted = [
        [field("postcode"), formatters.postcode],
        [field("email"), formatters.email],
        [field("date_of_birth"), formatters.ukDate],
        [field("available_start_date"), formatters.ukDate],
        [field("available_end_date"), formatters.ukDate],
    ];
    for (const [input, format] of formatted) {
        input?.addEventListener("input", event => format(input, event));
    }

    // Phone: the number goes after the code chosen in the dropdown, so a UK
    // number is typed without its first 0, as "7123 456789". The 0 is put back
    // when sending, since the Apps Script expects UK numbers as "07123 456789".
    // Other countries take 4 to 14 digits.
    const phone = field("phone");
    const phoneCountry = document.getElementById("apply-phone-country");
    const phoneHint = document.getElementById("apply-phone-hint");
    const phoneErrorText = document.getElementById(phone.dataset.error).lastChild;
    const phoneRules = {
        uk: {
            maxLength: 11,
            pattern: "[1-9]\\d{3} \\d{6}",
            hint: "Without the first 0, for example 7123 456789",
            error: "Enter your phone number without the first 0, 10 digits",
        },
        other: {
            maxLength: 20,
            pattern: "(?:\\d ?){4,14}",
            hint: "Your number without the country code",
            error: "Enter your number without the country code, 4 to 14 digits",
        },
    };
    const isUk = () => phoneCountry.value === "+44";

    const formatPhone = () => {
        if (isUk()) {
            // Drop a pasted +44 or 0044, then the 0 people type out of habit.
            let digits = phone.value.trim().replace(/^(\+|00)\s*4\s*4/, "").replace(/\D+/g, "");
            digits = digits.replace(/^0+/, "").slice(0, 10);
            phone.value = digits.length > 4 ? `${digits.slice(0, 4)} ${digits.slice(4)}` : digits;
            return;
        }
        let value = phone.value;
        // A pasted "+33 6…" loses the code, which the dropdown already holds.
        if (value.trim().startsWith("+")) {
            const code = phoneCountry.value.slice(1);
            // Skip the code's digits even when pasted with spaces, like "+1 242 555…".
            value = value.replace(/^\s*\+\s*/, "");
            const prefix = new RegExp(`^${[...code].join("\\s*")}\\s*`);
            value = value.replace(prefix, "");
        }
        let digits = 0;
        phone.value = [
            ...value
                .replace(/[^\d ]+/g, "")
                .replace(/ {2,}/g, " ")
                .replace(/^ /, ""),
        ]
            .filter(char => char === " " || ++digits <= 14)
            .join("");
    };

    const updatePhoneCountry = () => {
        const rules = isUk() ? phoneRules.uk : phoneRules.other;
        phone.maxLength = rules.maxLength;
        phone.pattern = rules.pattern;
        phoneHint.textContent = rules.hint;
        phoneErrorText.textContent = rules.error;
        if (phone.value) formatPhone();
        syncField(phone);
    };
    phone.addEventListener("input", formatPhone);
    phoneCountry.addEventListener("change", updatePhoneCountry);
    updatePhoneCountry();

    // Collapse runs of spaces and trim once someone leaves a text field.
    for (const input of form.querySelectorAll("input:not([type]), input[type='text'], textarea")) {
        input.addEventListener("change", () => {
            input.value = input.value.trim().replace(/[ \t]+/g, " ");
            syncField(input);
        });
    }

    /* Checks beyond what the HTML attributes cover */

    // Full name: at least two words, each longer than one letter.
    const name = field("full_name");
    const checkName = () => {
        const words = name.value.trim().split(/\s+/).filter(Boolean);
        const ok = !name.value || (words.length >= 2 && words.every(word => word.length > 1));
        name.setCustomValidity(ok ? "" : "Enter your full name, first and last.");
        syncField(name);
    };
    name.addEventListener("input", checkName);

    // Date of birth: a real date, and 18 or over.
    const dob = field("date_of_birth");
    const dobFallback = "Enter a real date as DD/MM/YYYY. You must be 18 or over";
    const checkDob = () => {
        if (!dob.value) return setError(dob, "", dobFallback);
        const born = parseUkDate(dob.value);
        if (!born) return setError(dob, "Enter a real date as DD/MM/YYYY.", dobFallback);
        const eighteenth = new Date(born.getFullYear() + 18, born.getMonth(), born.getDate());
        setError(dob, eighteenth > new Date() ? "You must be 18 or over to apply." : "", dobFallback);
    };
    dob.addEventListener("input", checkDob);

    // Yes or No questions where only Yes can go on.
    const mustBeYes = {
        uk_work_permission: "You need permission to work in the UK to join.",
        dbs_check_consent: "You need to agree to a basic DBS check to join.",
    };
    for (const [groupName, message] of Object.entries(mustBeYes)) {
        const radios = [...form.querySelectorAll(`input[name='${groupName}']`)];
        for (const radio of radios) {
            radio.addEventListener("change", () => {
                const saidNo = radios.find(r => r.checked)?.value === "No";
                for (const r of radios) setError(r, saidNo ? message : "", "Choose Yes or No");
            });
        }
    }

    // Files: no bigger than 10 MB.
    for (const input of form.querySelectorAll("input[type='file']")) {
        const fallback = document.getElementById(input.dataset.error)?.lastChild.textContent;
        input.addEventListener("change", () => {
            const files = [...input.files];
            const tooMany = files.length > MAX_SUPPORTING_FILES;
            const tooBig = files.some(file => file.size > MAX_FILE_BYTES);
            const message = tooMany
                ? `Choose up to ${MAX_SUPPORTING_FILES} files.`
                : tooBig
                  ? "Choose files under 10 MB each."
                  : "";
            setError(input, message, fallback);
        });
    }

    // Availability: at least one slot ticked, or written below.
    const slots = [...form.querySelectorAll("input[name='availability']")];
    const otherAvailability = field("availability_other");
    const checkAvailability = () => {
        const message =
            slots.some(box => box.checked) || otherAvailability.value.trim()
                ? ""
                : "Tick at least one slot, or describe your availability below.";
        for (const box of slots) {
            box.setCustomValidity(message);
            syncField(box);
        }
    };
    for (const box of slots) box.addEventListener("change", checkAvailability);
    otherAvailability.addEventListener("input", checkAvailability);
    checkAvailability();

    // Start date: after today. In range mode, the end comes after the start.
    const start = field("available_start_date");
    const end = field("available_end_date");
    const endField = document.getElementById("apply-end-field");
    const startFallback = "Enter a date after today as DD/MM/YYYY";
    const endFallback = "Enter a date after your earliest start date, as DD/MM/YYYY";
    const checkDates = () => {
        const isRange = form.querySelector("input[name='start_date_mode']:checked")?.value === "range";
        endField.hidden = !isRange;
        end.required = isRange;
        if (!isRange) end.value = "";

        const startDate = parseUkDate(start.value);
        if (start.value) {
            setError(start, startDate > startOfToday() ? "" : "Enter a date after today as DD/MM/YYYY.", startFallback);
        }
        const endDate = parseUkDate(end.value);
        const endOk = !isRange || !end.value || (endDate && (!startDate || endDate > startDate));
        setError(end, endOk ? "" : "Enter a date after your earliest start date, as DD/MM/YYYY.", endFallback);
    };
    for (const input of [start, end]) input.addEventListener("input", checkDates);
    for (const radio of form.querySelectorAll("input[name='start_date_mode']")) {
        radio.addEventListener("change", checkDates);
    }

    // Long answers: a gentle nudge while they're under 15 words. It never blocks.
    const nudges = [
        [field("cat_experience"), document.getElementById("apply-experience-nudge")],
        [field("why_join_matchmaker"), document.getElementById("apply-why-nudge")],
    ];
    for (const [textarea, nudge] of nudges) {
        textarea.addEventListener("input", () => {
            const words = textarea.value.trim().split(/\s+/).filter(Boolean).length;
            nudge.hidden = words === 0 || words >= 15;
        });
    }

    /* One question at a time, like the original form */

    // Validation is done question by question here, so the browser
    // mustn't block the submit over a field on a hidden question.
    form.noValidate = true;
    form.classList.add("is-stepped");

    const questions = [...form.querySelectorAll(".apply-question")];
    const progress = document.getElementById("apply-progress");
    const progressText = progress.querySelector(".apply-progress-text");
    const progressBar = progress.querySelector("progress");
    const backButton = form.querySelector(".apply-back");
    const panel = form.closest(".form-panel");
    let current = 0;

    const fieldsIn = question =>
        // Skip fields hidden inside the question (the range end date), not the question itself.
        [...question.querySelectorAll("input, select, textarea")].filter(
            input => !input.closest("[hidden]:not(.apply-question)"),
        );

    // Shows each error in the question and reports the first one.
    // Returns whether the question can be left.
    const checkQuestion = question => {
        const fields = fieldsIn(question);
        const firstInvalid = fields.find(input => !input.matches(":valid"));
        question.classList.toggle("is-tried", Boolean(firstInvalid));
        for (const input of fields) syncField(input);
        if (firstInvalid) {
            firstInvalid.reportValidity();
            firstInvalid.focus();
        }
        return !firstInvalid;
    };

    const showQuestion = (index, { focus = true } = {}) => {
        current = index;
        questions.forEach((question, i) => {
            question.hidden = i !== index;
        });

        const isLast = index === questions.length - 1;
        progress.hidden = false;
        progressText.textContent = `Question ${index + 1} of ${questions.length}`;
        progressBar.max = questions.length;
        progressBar.value = index + 1;
        backButton.hidden = index === 0;
        submitButton.textContent = isLast ? "Submit application" : "Continue";
        status.textContent = "";

        if (!focus) return;
        if (panel.getBoundingClientRect().top < 0) panel.scrollIntoView({ block: "start" });
        // Typing fields get the cursor. Choices get the heading, so the
        // question is read out before the options.
        const question = questions[index];
        const input = question.querySelector("input:not([type='radio'], [type='checkbox'], [type='file']), textarea");
        const heading = question.querySelector(".apply-question-title");
        heading.tabIndex = -1;
        (input ?? heading).focus({ preventScroll: true });
    };

    backButton.addEventListener("click", () => showQuestion(current - 1));
    showQuestion(0, { focus: false });

    /* Sending */

    let sending = false;

    form.addEventListener("submit", async event => {
        event.preventDefault();
        if (sending) return;

        // Continue (or Enter in a field): check this question, then move on.
        if (!checkQuestion(questions[current])) return;
        if (current < questions.length - 1) {
            showQuestion(current + 1);
            return;
        }

        // Last question: make sure nothing earlier has become invalid.
        const firstBad = questions.findIndex(question => fieldsIn(question).some(input => !input.matches(":valid")));
        if (firstBad !== -1) {
            showQuestion(firstBad);
            checkQuestion(questions[firstBad]);
            return;
        }

        // Bots fill in the hidden field. Act as if it worked and send nothing.
        if (field("website").value) {
            form.hidden = true;
            document.getElementById(form.dataset.applyThanks).hidden = false;
            return;
        }

        sending = true;
        const buttonText = submitButton.textContent;
        submitButton.disabled = true;
        status.textContent = "";

        try {
            const data = new FormData(form);
            const payload = {};
            for (const [key, value] of data) {
                if (!["availability", "proof_of_id", "cv_file", "supporting_files", "website"].includes(key)) {
                    payload[key] = String(value).trim();
                }
            }
            payload.availability = data.getAll("availability");
            // UK numbers get their 0 back ("07123 456789"), as the script expects.
            // Others carry their code.
            if (isUk()) {
                const digits = `0${payload.phone.replace(/\D+/g, "")}`;
                payload.phone = `${digits.slice(0, 5)} ${digits.slice(5)}`;
            } else {
                payload.phone = `${phoneCountry.value} ${payload.phone}`;
            }

            submitButton.textContent = "Preparing your files…";
            const idFile = field("proof_of_id").files[0];
            const cvFile = field("cv_file").files[0];
            payload.proof_of_id = idFile ? await readFile(idFile) : null;
            payload.cv_file = cvFile ? await readFile(cvFile) : null;
            payload.supporting_files = await Promise.all([...field("supporting_files").files].map(readFile));

            submitButton.textContent = "Sending…";
            const response = await fetch(form.action, {
                method: "POST",
                // Plain text avoids a CORS preflight, which Apps Script can't answer.
                headers: { "Content-Type": "text/plain;charset=utf-8" },
                body: JSON.stringify(payload),
                signal: AbortSignal.timeout(60000),
            });
            const result = await response.json();
            if (result.status !== "success") {
                // The script explains what to fix in plain words, so show it.
                const error = new Error(result.message || `HTTP ${response.status}`);
                error.userMessage = result.message;
                throw error;
            }

            const thanks = document.getElementById(form.dataset.applyThanks);
            form.reset();
            updatePhoneCountry();
            for (const question of questions) question.classList.remove("is-tried");
            showQuestion(0, { focus: false });
            form.hidden = true;
            thanks.hidden = false;
            thanks.querySelector("[tabindex='-1']")?.focus();
        } catch (error) {
            console.error("Application not sent:", error);
            status.textContent = error.userMessage
                ? `Your application didn't send: ${error.userMessage}`
                : "Sorry, your application didn't send. Please try again, or email catsandkittenssitter@gmail.com.";
        } finally {
            sending = false;
            submitButton.disabled = false;
            submitButton.textContent = current === questions.length - 1 ? buttonText : "Continue";
        }
    });
}

/* ---------- Years in cat sitting ---------- */

// Writes the number of years as a word. It goes up each September, the
// anniversary month, so "five" stays until the next one. The word in the
// HTML is what people see without JavaScript.
const YEAR_WORDS = [
    "zero",
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "eleven",
    "twelve",
];

function initYearsCount() {
    for (const el of document.querySelectorAll(".sitters-years")) {
        const startYear = Number(el.dataset.startYear);
        const anniversaryMonth = Number(el.dataset.anniversaryMonth) || 1;
        if (!startYear) continue;
        const now = new Date();
        // Months are 1 to 12 here, so this counts anniversaries already reached.
        const passed = now.getFullYear() - startYear - (now.getMonth() + 1 < anniversaryMonth ? 1 : 0);
        if (passed >= 0 && passed < YEAR_WORDS.length) el.textContent = YEAR_WORDS[passed];
    }
}

initNav();
initForms();
initYearsCount();
