/**
 * Declaration schemas live with the spec.
 *
 * The declaration itself tells us which schema version it was built for, so we
 * can fetch that exact schema rather than guessing. If the declaration omits a
 * schema version, we fall back to the latest one; handy for poking around,
 * though versioned is better for real integrations.
 */
const SCHEMA_BASE =
	"https://raw.githubusercontent.com/Deep-Keep-Group/keepright-spec/main/schemas";

let ajvPromise;

/** Compiled validators keyed by schema URL (one per schemaVersion file). */
const validatorCache = new Map();

/**
 * Load Ajv once, lazily.
 *
 * The demo has no build step and no npm install. Importing Ajv from esm.sh
 * keeps the example as "open this on a local server and go". If you are putting
 * this into a production app, pin and bundle your dependencies in the normal
 * way, because future-you enjoys reproducible builds.
 */
async function getAjv() {
	if (!ajvPromise) {
		ajvPromise = (async () => {
			const { default: Ajv } = await import(
				"https://esm.sh/ajv@8.17.1/dist/2020.js"
			);
			const { default: addFormats } = await import(
				"https://esm.sh/ajv-formats@3.0.1"
			);
			const ajv = new Ajv({ allErrors: true, strict: false });
			addFormats(ajv);
			return ajv;
		})();
	}
	return ajvPromise;
}

/**
 * Return a compiled validator for this schema file.
 *
 * Every versioned schema file in keepright-spec shares the same canonical $id
 * (https://keepright.info/schemas/keepright-declaration.schema.json). If we
 * passed that through to a reused Ajv instance, loading a second declaration
 * would spam the console with "schema already exists". Humans do not need that.
 *
 * We give each fetched file a unique $id (its URL) and cache the compiled
 * validator so repeat loads of the same version stay quiet too.
 */
async function getValidator(schemaUrl, schema) {
	const cached = validatorCache.get(schemaUrl);
	if (cached) {
		return cached;
	}

	const ajv = await getAjv();
	const validate = ajv.compile({ ...schema, $id: schemaUrl });
	validatorCache.set(schemaUrl, validate);
	return validate;
}

/** Build the schema URL for the declaration's schema version. */
function schemaUrlForVersion(schemaVersion) {
	if (schemaVersion) {
		return `${SCHEMA_BASE}/keepright-declaration.${schemaVersion}.schema.json`;
	}
	return `${SCHEMA_BASE}/keepright-declaration.latest.schema.json`;
}

/**
 * Validate a declaration against the declaration schema.
 *
 * The return shape is deliberately simple: `{ ok, schemaUrl, message }`.
 * Rendering code should not need to know Ajv's internal error format. It just
 * needs to say "valid", or "not valid, and here's the gist".
 */
function validationResult(validate, declaration, schemaUrl) {
	const ok = validate(declaration);

	if (ok) {
		return { ok: true, schemaUrl, message: "Valid against the declaration schema." };
	}

	const detail = (validate.errors || [])
		.slice(0, 3)
		.map((error) => `${error.instancePath || "/"} ${error.message}`)
		.join("; ");

	return {
		ok: false,
		schemaUrl,
		message: detail || "Does not match the declaration schema.",
	};
}

export async function validateDeclaration(declaration) {
	const schemaVersion = declaration.spec?.schemaVersion;
	const schemaUrl = schemaUrlForVersion(schemaVersion);

	const cachedValidator = validatorCache.get(schemaUrl);
	if (cachedValidator) {
		return validationResult(cachedValidator, declaration, schemaUrl);
	}

	const response = await fetch(schemaUrl, { cache: "force-cache" });
	if (!response.ok) {
		return {
			ok: false,
			schemaUrl,
			// Network/schema fetch failure is a warning for the viewer, not a
			// reason to throw away the declaration. We can still show the data.
			message: `Could not load declaration schema (${response.status}).`,
		};
	}

	const schema = await response.json();
	const validate = await getValidator(schemaUrl, schema);
	return validationResult(validate, declaration, schemaUrl);
}
