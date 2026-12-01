/**
 * ============================================================================
 * CATS AND KITTENS SITTER - MAIN SCRIPT
 * ============================================================================
 *
 * This script handles:
 * - Form submission and validation
 * - Date picker constraints and validation
 * - Navigation menu interactions
 * - Checkbox group management
 * - Image gallery navigation
 * - Expandable content toggles
 */

/**
 * ============================================================================
 * SECTION 1: UTILITY FUNCTIONS
 * ============================================================================
 * Core helper functions used throughout the script
 */

/**
 * Converts a Date object to YYYY-MM-DD in the visitor's local time zone.
 * Used for HTML5 date input min/max attributes. (toISOString() would use UTC,
 * which is a day behind between midnight and 1am during British Summer Time.)
 * @param {Date} date - The date to convert
 * @returns {string} Date in YYYY-MM-DD format
 */
const getDateString = date => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
};

/**
 * Parses a date input value (YYYY-MM-DD) as local midnight.
 * @param {string} value - The input's value
 * @returns {Date|null} The date, or null if the value is empty or invalid
 */
const parseDateInput = value => {
    if (!value) return null;
    const date = new Date(`${value}T00:00`);
    return Number.isNaN(date.getTime()) ? null : date;
};

/**
 * Common email providers, most used first. Typing "@" and a letter fills in
 * the first one that starts with it, so "@h" gives "@hotmail.com". The
 * suggestion follows what's typed next ("@hotmail.co." gives hotmail.co.uk)
 * and is dropped once nothing matches, so other addresses type normally.
 * Keep this list the same as the one in the-cat-matchmaker/js/main.js.
 */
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

/**
 * Cuts a provider's domain typed again after itself back to one copy:
 * "jo@gmail.commail.com" and "jo@gmail.com@gmail.com" become "jo@gmail.com".
 * @param {string} value - The email address
 * @returns {string} The address with any repeat removed
 */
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

/**
 * Fills in email providers as someone types, drops spaces, and undoes a
 * repeated domain. Same as completeEmail in the-cat-matchmaker/js/main.js.
 * @param {HTMLInputElement} input - Email input element
 * @param {InputEvent} event - The input event
 */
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

/**
 * Trims leading/trailing whitespace from common text inputs.
 * Keeps UX identical while preventing accidental spaces breaking validation.
 * @param {HTMLFormElement} form - The form being submitted
 */
const sanitizeTextInputs = form => {
    const fieldsToTrim = ["full-name", "email", "postcode", "how-hear", "message"];
    fieldsToTrim.forEach(id => {
        const el = form.querySelector(`#${id}`);
        if (el && typeof el.value === "string") {
            el.value = el.value.trim();
        }
    });
};

/**
 * Ensures there is a reusable inline status element per form.
 * Used for success/error feedback without modal alerts.
 * @param {HTMLFormElement} form - The form to attach status to
 * @returns {HTMLElement} The status element
 */
const getOrCreateStatusEl = form => {
    let statusEl = form.querySelector(".form-status");
    if (!statusEl) {
        statusEl = document.createElement("div");
        statusEl.className = "form-status";
        statusEl.setAttribute("role", "status");
        statusEl.style.marginTop = "1em";
        statusEl.style.fontSize = "0.95rem";
        statusEl.style.fontWeight = "600";
        statusEl.style.textAlign = "center";
        form.append(statusEl);
    }
    return statusEl;
};

/**
 * Renders inline status messages near the form submit area.
 * @param {HTMLFormElement} form - Target form
 * @param {string} message - Message to display (empty to clear)
 * @param {"success"|"error"|"info"} type - Visual style hint
 */
const renderFormStatus = (form, message, type = "info") => {
    const statusEl = getOrCreateStatusEl(form);
    statusEl.textContent = message;

    const colorMap = {
        success: "#37c978",
        error: "#ff6b6b",
        info: "#d9d7c7",
    };
    statusEl.style.color = colorMap[type] || colorMap.info;
};

/**
 * Formats and validates the phone input into UK style (digits only, space after 5 digits).
 * Also sets custom validity to surface native errors when incomplete.
 * @param {HTMLInputElement} phoneInput - Phone input element
 */
const formatPhoneInput = phoneInput => {
    if (!phoneInput) return;
    let digits = phoneInput.value.replace(/\D+/g, "");
    if (digits.length > 11) digits = digits.slice(0, 11);

    if (digits.length > 5) {
        phoneInput.value = `${digits.slice(0, 5)} ${digits.slice(5)}`;
    } else {
        phoneInput.value = digits;
    }

    if (digits.length === 0) {
        phoneInput.setCustomValidity("");
    } else if (digits.length < 11) {
        phoneInput.setCustomValidity("Please enter your full phone number (11 digits).");
    } else {
        phoneInput.setCustomValidity("");
    }
};

/**
 * Normalizes postcode input to uppercase and standard spacing.
 * @param {HTMLInputElement} postcodeInput - Postcode input element
 */
const normalizePostcodeInput = postcodeInput => {
    if (!postcodeInput) return;
    let rawValue = postcodeInput.value.toUpperCase().replace(/\s+/g, "");
    if (rawValue.length > 7) rawValue = rawValue.slice(0, 7);

    if (rawValue.length > 4) {
        const splitIndex = rawValue.length - 3;
        postcodeInput.value = `${rawValue.slice(0, splitIndex)} ${rawValue.slice(splitIndex)}`;
    } else {
        postcodeInput.value = rawValue;
    }
};

/**
 * Ensures phone number meets UK length (11 digits).
 * @param {HTMLFormElement} form - Target form
 * @returns {boolean} True if the phone number is complete
 */
const isPhoneComplete = form => {
    const telInput = form.querySelector("#tel");
    if (!telInput) return true; // If the field is absent, don't block submission
    const digits = telInput.value.replace(/\D+/g, "");
    return digits.length === 11;
};

/**
 * Prevents form submission if postcode not fully entered.
 * @param {HTMLFormElement} form - Target form
 * @returns {boolean} True if postcode looks complete
 */
const isPostcodeComplete = form => {
    const postcodeInput = form.querySelector("#postcode");
    if (!postcodeInput) return true;
    const value = postcodeInput.value.replace(/\s+/g, "");
    return value.length >= 5; // Minimum length for a valid UK postcode without space
};

/**
 * Validates that at least one time slot or "No Preference" is selected.
 * @returns {boolean} True if a selection exists, false otherwise.
 */
const hasTimeSlotSelection = () => {
    const hasSpecificSlot = timeSlots.some(slot => slot?.checked);
    const hasNone = !!noneCheckbox?.checked;
    return hasSpecificSlot || hasNone;
};

/**
 * ============================================================================
 * SECTION 2: DOM ELEMENT CACHE
 * ============================================================================
 * Cached DOM references to avoid repeated DOM queries
 */

// Navigation elements
const hamburgerBtn = document.getElementById("hamburger");
const hamburgerMenu = document.getElementById("hamburger-menu");

// Form and input elements
const startDateInput = document.getElementById("start-date");
const endDateInput = document.getElementById("end-date");
const timeSlotCheckboxes = document.querySelectorAll('input[name="time-slot"]');
const noneCheckbox = document.getElementById("none");

// UI component elements
const readMoreButtons = document.querySelectorAll(".read-more");

// Time slot checkbox references for easier access
const timeSlots = [
    document.getElementById("morning"),
    document.getElementById("afternoon"),
    document.getElementById("evening"),
];

/**
 * ============================================================================
 * SECTION 3: FORM HANDLING & SUBMISSION
 * ============================================================================
 * Manages enquiry form submission to Google Apps Script
 */

/**
 * Handles form submission with loading state feedback
 * Sends data to Google Apps Script for email delivery
 * Shows success/error messages and resets form on completion
 */
document.querySelectorAll("#enquiry-form").forEach(form => {
    form.addEventListener("submit", e => {
        e.preventDefault();

        const submitBtn = form.querySelector("button[type='submit']");
        const originalText = submitBtn?.innerText || "Send";

        // Normalize text inputs before validation (prevents trailing-space failures)
        sanitizeTextInputs(form);

        // Clear any previous status message
        renderFormStatus(form, "", "info");

        // Require complete UK phone number (11 digits)
        if (!isPhoneComplete(form)) {
            renderFormStatus(form, "Please enter your full phone number (11 digits).", "error");
            const telInput = form.querySelector("#tel");
            if (telInput) telInput.focus();
            return;
        }

        // Require complete postcode
        if (!isPostcodeComplete(form)) {
            renderFormStatus(form, "Please enter a valid postcode.", "error");
            const postcodeInput = form.querySelector("#postcode");
            if (postcodeInput) postcodeInput.focus();
            return;
        }

        // Require at least one time slot or "No Preference"
        if (!hasTimeSlotSelection()) {
            renderFormStatus(form, "Please select at least one preferred time slot or choose No Preference.", "error");
            return;
        }

        // Browser validity check (blocks submit if any constraint fails)
        if (!form.reportValidity()) return;

        // Display loading state
        if (submitBtn) {
            submitBtn.innerText = "Sending...";
            submitBtn.disabled = true;
        }

        // Send form data to Google Apps Script endpoint
        fetch(
            "https://script.google.com/macros/s/AKfycbyOEt3e98o0n9UF9hZJAUCtk-R43gZ0tOWo5r0fw9xXZ4t3VnNjDVd0y6RmWx94OTd1Vw/exec",
            {
                method: "POST",
                body: new FormData(form),
            },
        )
            .then(response => {
                if (!response.ok) throw new Error("Network response was not ok.");
                renderFormStatus(form, "Thank you! Your message has been sent.", "success");
                form.reset();
            })
            .catch(error => {
                console.error("Error!", error.message);
                renderFormStatus(form, "Something went wrong sending your message. Please try again.", "error");
            })
            .finally(() => {
                // Restore button to original state
                if (submitBtn) {
                    submitBtn.innerText = originalText;
                    submitBtn.disabled = false;
                }
            });
    });
});

/**
 * ============================================================================
 * SECTION 4: DATE VALIDATION & CONSTRAINTS
 * ============================================================================
 * Ensures users can only select future dates and valid date ranges
 */

/**
 * Calculate tomorrow's date for minimum date constraints
 * Prevents users from selecting today or past dates
 */
const tomorrow = new Date();
tomorrow.setDate(tomorrow.getDate() + 1);
const tomorrowStr = getDateString(tomorrow);

// End date can't be before tomorrow, even before a start date is picked
endDateInput?.setAttribute("min", tomorrowStr);

// Set minimum date for start date input (prevents past date selection)
if (startDateInput) {
    startDateInput.setAttribute("min", tomorrowStr);

    // When start date changes, update end date constraints
    startDateInput.addEventListener("change", () => {
        const startDate = parseDateInput(startDateInput.value);

        // Start date cleared: fall back to the default minimum
        if (!startDate) {
            endDateInput?.setAttribute("min", tomorrowStr);
            return;
        }

        // End date must be at least 1 day after start date
        const minEndDate = new Date(startDate);
        minEndDate.setDate(minEndDate.getDate() + 1);
        const minEndDateStr = getDateString(minEndDate);
        endDateInput?.setAttribute("min", minEndDateStr);

        // Clear end date if it's now before the new minimum
        // (YYYY-MM-DD strings compare correctly as text)
        if (endDateInput?.value && endDateInput.value < minEndDateStr) {
            endDateInput.value = "";
        }
    });
}

// Validate end date on change (prevent dates before the current minimum)
if (endDateInput) {
    endDateInput.addEventListener("change", () => {
        const minEndDateStr = endDateInput.getAttribute("min") || tomorrowStr;
        if (endDateInput.value && endDateInput.value < minEndDateStr) {
            endDateInput.value = "";
        }
    });
}

// Prevent inputs without a space character for id="full-name"

const fullNameInput = document.getElementById("full-name");
if (fullNameInput) {
    fullNameInput.addEventListener("input", () => {
        if (!fullNameInput.value.includes(" ")) {
            fullNameInput.setCustomValidity("Please enter both your first and last name.");
        } else {
            fullNameInput.setCustomValidity("");
        }
    });
}

/**
 * ============================================================================
 * SECTION 5:  FORM NUMBER LENGTH MANAGEMENT
 * ============================================================================
 * Handles insanely long number inputs
 */

/**
 * Ensures that a number >= 99 cannot be entered into id="cat-num" input
 */

const catNumInput = document.getElementById("cat-num");
if (catNumInput) {
    catNumInput.addEventListener("input", () => {
        const value = parseInt(catNumInput.value, 10);
        if (Number.isNaN(value)) return;
        if (value < 1) catNumInput.value = "1";
        if (value >= 99) catNumInput.value = "99";
    });
}

/**
 * Ensures that a number > 3 cannot be entered into id="visits-per-day" input
 */

const visitsPerDayInput = document.getElementById("visits-per-day");
if (visitsPerDayInput) {
    visitsPerDayInput.addEventListener("input", () => {
        const value = parseInt(visitsPerDayInput.value, 10);
        if (Number.isNaN(value)) return;
        if (value < 1) visitsPerDayInput.value = "1";
        if (value > 3) visitsPerDayInput.value = "3";
    });
}

/**
 * Ensures phone number input is 12 characters and includes a space after first 5 characters (UK format) - id="tel"
 *
 */

const phoneInput = document.getElementById("tel");
if (phoneInput) {
    phoneInput.addEventListener("input", () => {
        // Keep digits-only string, then format with a single space after 5 chars (UK style)
        let digits = phoneInput.value.replace(/\D+/g, "");
        if (digits.length > 11) digits = digits.slice(0, 11);

        if (digits.length > 5) {
            phoneInput.value = `${digits.slice(0, 5)} ${digits.slice(5)}`;
        } else {
            phoneInput.value = digits;
        }

        // Set validity so submit can surface inline error when incomplete
        if (digits.length === 0) {
            phoneInput.setCustomValidity("");
        } else if (digits.length < 11) {
            phoneInput.setCustomValidity("Please enter your full phone number (11 digits).");
        } else {
            phoneInput.setCustomValidity("");
        }
    });
}

/**
 * Fills in common email providers ("@h" gives "@hotmail.com"), drops spaces
 * and undoes a repeated domain ("@gmail.commail.com") - id="email"
 */

const emailInput = document.getElementById("email");
if (emailInput) {
    emailInput.addEventListener("input", event => completeEmail(emailInput, event));
}

// Ensures postcode is uppercase, 8 characters total, with 1 being a space character between each 3 characters - id="postcode"

const postcodeInput = document.getElementById("postcode");

if (postcodeInput) {
    postcodeInput.addEventListener("input", () => {
        // 1. Remove all spaces and convert to uppercase to get the "raw" value
        let rawValue = postcodeInput.value.toUpperCase().replace(/\s+/g, "");

        // 2. Limit to 7 characters (the maximum length of a raw UK postcode without space)
        if (rawValue.length > 7) {
            rawValue = rawValue.slice(0, 7);
        }

        // 3. If the length is 5, 6, or 7, insert the space before the last 3 characters
        if (rawValue.length > 4) {
            const splitIndex = rawValue.length - 3;
            postcodeInput.value = rawValue.slice(0, splitIndex) + " " + rawValue.slice(splitIndex);
        } else {
            // If less than 5 characters, just show the raw value
            postcodeInput.value = rawValue;
        }
    });
}

/**
 * ============================================================================
 * SECTION 6: CHECKBOX MANAGEMENT
 * ============================================================================
 * Handles mutually exclusive checkbox groups for form fields
 */

/**
 * Time slot selection with "No Preference" fallback
 * - Selecting any time slot unchecks "No Preference"
 * - Selecting all three time slots automatically switches to "No Preference"
 * - Selecting "No Preference" clears all time slot selections
 */

document.querySelectorAll(".only-one").forEach(checkbox => {
    checkbox.addEventListener("change", function () {
        if (this.checked) {
            // Uncheck all other checkboxes in the group
            document.querySelectorAll(".only-one").forEach(cb => {
                if (cb !== this) cb.checked = false;
            });
        }
    });
});

timeSlotCheckboxes.forEach(checkbox => {
    checkbox.addEventListener("change", function () {
        // Clear "No Preference" if selecting a specific time slot
        if (this.checked && this.id !== "none") {
            noneCheckbox.checked = false;
        }

        // Switch to "No Preference" if all time slots are selected
        if (timeSlots.every(slot => slot.checked)) {
            timeSlots.forEach(slot => (slot.checked = false));
            noneCheckbox.checked = true;
        }
    });
});

// Handle "No Preference" checkbox selection
if (noneCheckbox) {
    noneCheckbox.addEventListener("change", function () {
        if (this.checked) {
            // Clear all time slot selections when "No Preference" is chosen
            timeSlots.forEach(slot => {
                if (slot) slot.checked = false;
            });
        }
    });
}

/**
 * ============================================================================
 * SECTION 7: NAVIGATION & UI INTERACTIONS
 * ============================================================================
 * Handles menu toggles and expandable content
 */

/**
 * Mobile hamburger menu toggle
 * Shows/hides navigation menu on small screens
 */
if (hamburgerBtn && hamburgerMenu) {
    hamburgerBtn.addEventListener("click", () => {
        const isHidden = hamburgerMenu.classList.toggle("display-none-hamburger");
        hamburgerBtn.setAttribute("aria-expanded", String(!isHidden));
    });
}

/**
 * Read more button toggle
 * Hides button when clicked to reveal additional content
 */
readMoreButtons.forEach(btn => {
    btn.addEventListener("click", () => {
        btn.style.display = "none";
    });
});

/**
 * ============================================================================
 * SECTION 8: IMAGE GALLERY
 * ============================================================================
 * Interactive carousel for displaying cat client photos
 */

/**
 * Creates and initializes an image gallery carousel
 * Features:
 * - Navigation between images with prev/next buttons
 * - Display counter (e.g., "1 / 7")
 * - Image captions with cat names
 *
 * @param {string} containerSelector - CSS selector for gallery container
 */
function createImageGallery(containerSelector) {
    const container = document.querySelector(containerSelector);
    if (!container) return;

    // Gallery element references
    const images = Array.from(container.querySelectorAll(".gallery-img"));
    const prevBtn = container.querySelector(".gallery-left-arrow");
    const nextBtn = container.querySelector(".gallery-right-arrow");
    const galleryIndexEl = container.querySelector("#gallery-index");
    const galleryCaption = container.querySelector(".gallery-caption");

    // Cat names for image captions (must match image count)
    const catNames = ["Oliver", "Zizi", "Nancy", "Sophia", "Mr Onions", "DaFu", "Bertie"];

    // Exit if required elements are missing
    if (!images.length || !prevBtn || !nextBtn) return;

    // Determine initial visible image (default to first)
    let currentIndex = Math.max(
        images.findIndex(img => !img.classList.contains("hidden-img")),
        0,
    );

    /**
     * Initialize gallery visibility state
     * Show current image, hide all others
     */
    images.forEach((img, index) => {
        img.classList.toggle("hidden-img", index !== currentIndex);
    });

    /**
     * Updates the gallery caption with the current cat's name
     * @param {number} [index=currentIndex] - Image index to caption
     */
    const updateCaption = (index = currentIndex) => {
        if (galleryCaption) {
            galleryCaption.textContent = `Meet ${catNames[index] ?? ""}`;
        }
    };

    /**
     * Transitions to a new image in the gallery
     * Updates visibility, counter, and caption
     * @param {number} newIndex - Index of image to display
     */
    const showImage = newIndex => {
        // Validate index and prevent redundant updates
        if (newIndex < 0 || newIndex >= images.length || newIndex === currentIndex) return;

        // Hide current image, show new image
        images[currentIndex].classList.add("hidden-img");
        images[newIndex].classList.remove("hidden-img");
        currentIndex = newIndex;

        // Update display counter
        galleryIndexEl.textContent = `${currentIndex + 1} / ${images.length}`;

        // Update caption
        updateCaption();
    };

    // Initialize caption display
    updateCaption();

    // Attach navigation event listeners
    prevBtn.addEventListener("click", () => currentIndex > 0 && showImage(currentIndex - 1));
    nextBtn.addEventListener("click", () => currentIndex < images.length - 1 && showImage(currentIndex + 1));
}

// Initialize gallery on page load
createImageGallery(".gallery-container");

/**
 * ============================================================================
 * SECTION 9: YEARS OF EXPERIENCE
 * ============================================================================
 * Same as initYearsCount in the-cat-matchmaker/js/main.js.
 * Writes the number of years as a word. It goes up each anniversary month
 * (data-anniversary-month), so the count only changes once a full year has
 * passed. The word in the HTML is what people see without JavaScript.
 */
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

initYearsCount();
