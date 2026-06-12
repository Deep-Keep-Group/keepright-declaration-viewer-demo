import { parseDeclarationJson } from "./declaration-parser.js";
import { renderDeclaration } from "./declaration-view.js";
import { validateDeclaration } from "./schema-validator.js";
import { buildSpecStructure, loadDeclarationSpec } from "./spec-structure.js";

/**
 * The viewer demo does one thing: take a declaration JSON file from the user
 * and render it as something humans can read.
 *
 * Again, no server is involved. Dragging a file here does not upload it to
 * KeepRight, Deep Keep, GitHub, or any mysterious cupboard under the stairs.
 * The browser reads the file locally, validates it if it can, then renders it.
 * When possible it also loads the matching spec, because the spec knows the
 * section order and follow-up relationships better than id guessing ever will.
 */
const dropzone = document.getElementById("dropzone");
const fileInput = document.getElementById("fileInput");
const viewer = document.getElementById("viewer");
const statusEl = document.getElementById("status");
const loadAnother = document.getElementById("loadAnother");

let validating = false;

/**
 * Shared status helper. `kind` is left as data for CSS to style, because the
 * JavaScript does not need to know what shade of bubblegum "warning" is today.
 */
function setStatus(message, kind = "info") {
	statusEl.textContent = message;
	statusEl.dataset.kind = kind;
	statusEl.hidden = !message;
}

/** Put the page back into "choose a file" mode. */
function showDropzone() {
	dropzone.hidden = false;
	viewer.hidden = true;
	loadAnother.hidden = true;
}

/**
 * Swap the dropzone for the rendered declaration.
 */
function showViewer(html) {
	viewer.innerHTML = html;
	viewer.hidden = false;
	dropzone.hidden = true;
	loadAnother.hidden = false;
	setStatus("");
	viewer.scrollIntoView({ behavior: "smooth", block: "start" });
}

/**
 * Parse, validate, load the matching spec, and render declaration text.
 *
 * Parsing errors stop the process because there is nothing useful to show.
 * Validation errors are different: we can still render the declaration, but we
 * tell the user it did not match the schema. Useful is better than precious.
 *
 * Spec loading is also allowed to fail. In that case the viewer falls back to
 * the self-describing declaration data and the parser's best-effort structure
 * guesses. The declaration still gets shown, but we say what happened.
 */
async function displayDeclaration(text) {
	setStatus("Reading declaration…");
	let declaration;
	try {
		declaration = parseDeclarationJson(text);
	} catch (error) {
		setStatus(error.message || "Could not read that declaration.", "error");
		return;
	}

	setStatus("Checking schema and loading the matching spec…");
	validating = true;
	let validation = null;
	let specLoad = null;
	try {
		[validation, specLoad] = await Promise.all([
			validateDeclaration(declaration),
			loadDeclarationSpec(declaration),
		]);
	} catch (error) {
		validation = {
			ok: false,
			message: error.message || "Schema check failed.",
		};
	} finally {
		validating = false;
	}

	const specStructure = specLoad?.ok
		? buildSpecStructure(specLoad.spec, declaration)
		: null;
	const html = renderDeclaration(declaration, {
		validation,
		specLoad,
		specStructure,
	});
	showViewer(html);

	if (validation?.ok && specLoad?.ok) {
		setStatus("Declaration loaded and schema check passed.", "success");
	} else if (validation?.ok && specLoad && !specLoad.ok) {
		setStatus(
			`Declaration loaded and schema check passed, but the matching spec could not be loaded. Using the declaration-only fallback.`,
			"warn",
		);
	} else if (validation) {
		setStatus(
			`Declaration loaded, but schema check reported: ${validation.message}`,
			"warn",
		);
	}
}

/**
 * Read a dropped/selected file as text.
 *
 * We do a tiny extension/type check so someone does not accidentally drop a
 * JPEG and wonder why the zine looks upset. The real truth comes from parsing
 * the JSON and, after that, schema validation.
 */
function readFile(file) {
	if (!file) return;
	if (!file.name.toLowerCase().endsWith(".json") && file.type !== "application/json") {
		setStatus("Please drop a .json declaration file.", "error");
		return;
	}
	const reader = new FileReader();
	reader.onload = () => {
		displayDeclaration(String(reader.result || ""));
	};
	reader.onerror = () => {
		setStatus("Could not read that file.", "error");
	};
	reader.readAsText(file);
}

/**
 * Stop the browser doing its default "open this file in the tab" behaviour.
 * We want to handle the drop ourselves.
 */
function preventDefaults(event) {
	event.preventDefault();
	event.stopPropagation();
}

// Drag/drop is chatty, so we wire the same prevention to the body for all of
// the relevant events.
for (const eventName of ["dragenter", "dragover", "dragleave", "drop"]) {
	document.body.addEventListener(eventName, preventDefaults, false);
}

// These two loops only change the visual state of the dropzone. The actual file
// read happens in the `drop` handler below.
for (const eventName of ["dragenter", "dragover"]) {
	dropzone.addEventListener(eventName, () => {
		dropzone.classList.add("is-dragover");
	});
}

for (const eventName of ["dragleave", "drop"]) {
	dropzone.addEventListener(eventName, () => {
		dropzone.classList.remove("is-dragover");
	});
}

dropzone.addEventListener("drop", (event) => {
	const file = event.dataTransfer?.files?.[0];
	readFile(file);
});

fileInput.addEventListener("change", () => {
	readFile(fileInput.files?.[0]);
	// Reset the input so choosing the same file again still fires `change`.
	fileInput.value = "";
});

loadAnother.addEventListener("click", () => {
	showDropzone();
	setStatus("");
});

showDropzone();
