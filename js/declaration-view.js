import {
	answerLabel,
	answerLabelPairs,
	answerText,
	formatDate,
	groupAnswers,
} from "./declaration-parser.js";
import { escapeHtml } from "./html.js";

/**
 * Render a declaration into the fancy zine-style viewer.
 *
 * The maker is a form because it has to collect answers. The viewer does not
 * have that job, so it can read more like a document: cover, sections, answer
 * entries, colophon, raw JSON at the end for anyone who wants the machine bit.
 *
 * If the matching spec was loaded, section order and follow-up ownership come
 * from there. If not, `declaration-parser.js` falls back to the declaration
 * alone. That fallback is useful, but the spec is the proper source of the
 * structure.
 */
const ACCENTS = ["pink", "cyan", "yellow", "blue", "green"];

/** Cycle through the loud colours without making every caller remember modulo. */
function accentForIndex(index) {
	return ACCENTS[index % ACCENTS.length];
}

/**
 * Render the main body of one answer.
 *
 * Checkbox answers become sticker chips. Single short answers become big
 * editorial text. Longer text gets a calmer prose class so it does not shout
 * the whole room down.
 */
function renderAnswerBody(answer) {
	const pairs = answerLabelPairs(answer);
	const isMulti =
		answer.answerType === "checkboxes" || pairs.length > 1;

	if (isMulti) {
		return `<ul class="entry__chips">${pairs
			.map(
				(pair, index) =>
					`<li class="chip chip--${accentForIndex(index)}">${escapeHtml(pair.label)}</li>`,
			)
			.join("")}</ul>`;
	}

	const text = answerText(answer) || "No answer supplied";
	const longish = text.length > 64;
	const sizeClass = longish ? "entry__a entry__a--prose" : "entry__a";
	return `<p class="${sizeClass}">${escapeHtml(text)}</p>`;
}

/**
 * "Tell us more" style labels add nothing once the text sits under its parent
 * answer, so we drop them and just show the elaboration.
 */
function isGenericDetailLabel(label) {
	return /^\s*tell us more/i.test(label || "");
}

/**
 * Render a folded follow-up answer.
 *
 * This is where "It's complicated..." and the text someone typed afterwards
 * become one readable unit. The detail is still preserved in the raw JSON, but
 * visually it belongs under the answer that triggered it.
 */
function renderDetail(detail) {
	const { answer, details } = detail;
	const label = answerLabel(answer);
	const caption =
		label && !isGenericDetailLabel(label)
			? `<span class="entry__more-label">${escapeHtml(label)}</span>`
			: "";
	const pairs = answerLabelPairs(answer);
	const isMulti = answer.answerType === "checkboxes" || pairs.length > 1;
	const body = isMulti
		? `<ul class="entry__chips">${pairs
				.map(
					(pair, index) =>
						`<li class="chip chip--${accentForIndex(index)}">${escapeHtml(pair.label)}</li>`,
				)
				.join("")}</ul>`
		: `<p class="entry__more-text">${escapeHtml(answerText(answer) || "No answer supplied")}</p>`;
	// Details can have their own details. It is not common, but supporting it
	// keeps the renderer aligned with the parser and costs almost nothing.
	const nested = (details || []).map(renderDetail).join("");
	return `<div class="entry__more">${caption}${body}${nested}</div>`;
}

/**
 * Render one top-level answer entry.
 *
 * These are numbered within their section, like a document or zine spread,
 * rather than trying to recreate the form layout the answer came from.
 */
function renderEntry(entry, index) {
	const { fieldId, answer, details } = entry;
	const more = (details || []).map(renderDetail).join("");
	return `<div class="entry">
  <div class="entry__rule" aria-hidden="true"><span>${String(index + 1).padStart(2, "0")}</span></div>
  <div class="entry__main">
    <p class="entry__q">${escapeHtml(answerLabel(answer))}</p>
    ${renderAnswerBody(answer)}
    ${more}
    <p class="entry__tag"><span class="entry__type">${escapeHtml(answer.answerType || "answer")}</span><code class="entry__id">${escapeHtml(fieldId)}</code></p>
  </div>
</div>`;
}

/** Render a section spread, such as "The Material" or "Machine Right". */
function renderSpread(group, sectionIndex) {
	const accent = accentForIndex(sectionIndex);
	const entries = group.items
		.map((entry, index) => renderEntry(entry, index))
		.join("");

	return `<section class="spread spread--${accent}" data-section="${escapeHtml(group.id)}">
  <header class="spread__head">
    <span class="spread__num" aria-hidden="true">${String(sectionIndex + 1).padStart(2, "0")}</span>
    <h3 class="spread__title">${escapeHtml(group.title)}</h3>
    <span class="spread__count">${group.items.length} answer${group.items.length === 1 ? "" : "s"}</span>
  </header>
  <div class="spread__body">${entries}</div>
</section>`;
}

/** One row in the colophon/provenance block. */
function renderColophonRow(label, value, { code = false } = {}) {
	const inner = code ? `<code>${escapeHtml(value)}</code>` : escapeHtml(value);
	return `<div class="colophon__row">
  <dt>${escapeHtml(label)}</dt>
  <dd>${inner}</dd>
</div>`;
}

/**
 * Render the whole declaration.
 *
 * Validation is optional because a viewer can still be useful without it. If
 * validation succeeded we give the cover a VALID stamp. If validation failed or
 * could not run, the zine still renders, but the colophon tells the truth.
 */
export function renderDeclaration(
	declaration,
	{ validation, specLoad, specStructure } = {},
) {
	const groups = groupAnswers(declaration, specStructure);
	const answerCount = groups.reduce(
		(sum, group) => sum + group.items.length,
		0,
	);
	const valid = Boolean(validation?.ok);
	const stampClass = valid ? "stamp--valid" : "stamp--loaded";

	const spreads = groups
		.map((group, index) => renderSpread(group, index))
		.join("");

	// This is a string renderer rather than a component framework. That keeps the
	// demo as plain browser JavaScript, but it means every value from the
	// declaration must be escaped before it lands in the HTML.
	return `<article class="zine">
  <header class="zine-cover">
    <span class="zshape zshape--tri" aria-hidden="true"></span>
    <span class="zshape zshape--dots" aria-hidden="true"></span>
    <span class="zshape zshape--bars" aria-hidden="true"></span>
    <span class="zshape zshape--circle" aria-hidden="true"></span>

    <p class="zine-cover__kicker">▚ A KEEPRIGHT DECLARATION ▚</p>
    <h2 class="zine-cover__id"><code>${escapeHtml(declaration.id)}</code></h2>
    <p class="zine-cover__filed">Filed ${escapeHtml(formatDate(declaration.createdAt))}</p>

    <div class="zine-cover__stats">
      <span class="stat stat--pink"><b>${answerCount}</b> answer${answerCount === 1 ? "" : "s"}</span>
      <span class="stat stat--cyan"><b>${groups.length}</b> section${groups.length === 1 ? "" : "s"}</span>
      <span class="stat stat--yellow">spec <b>${escapeHtml(declaration.spec?.specVersion || "?")}</b></span>
    </div>

    <div class="stamp ${stampClass}" aria-hidden="true">
      <span class="stamp__ring"></span>
      <span class="stamp__text">${valid ? "VALID" : "LOADED"}</span>
    </div>
  </header>

  <div class="dossier">${spreads}</div>

  <footer class="colophon">
    <h3 class="colophon__title">▣ Colophon &amp; provenance</h3>
    <dl class="colophon__grid">
      ${renderColophonRow("Release", declaration.spec?.release || "Not supplied")}
      ${renderColophonRow("Spec version", declaration.spec?.specVersion || "Not supplied", { code: true })}
      ${renderColophonRow("Schema version", declaration.spec?.schemaVersion || "Not supplied", { code: true })}
      ${renderColophonRow("Locale", declaration.spec?.locale || "Not supplied", { code: true })}
      ${renderColophonRow("Fetched", declaration.spec?.fetchedAt ? formatDate(declaration.spec.fetchedAt) : "Not supplied")}
      ${
				declaration.spec?.repo?.sourceUrl
					? `<div class="colophon__row colophon__row--wide">
        <dt>Spec source</dt>
        <dd><a href="${escapeHtml(declaration.spec.repo.sourceUrl)}" target="_blank" rel="noopener">${escapeHtml(declaration.spec.repo.sourceUrl)}</a></dd>
      </div>`
					: ""
			}
    </dl>
    ${
			validation
				? `<p class="colophon__validation ${valid ? "is-ok" : "is-warn"}">${valid ? "✓ " : "▲ "}${escapeHtml(validation.message)}</p>`
				: ""
		}
    ${
			specLoad
				? `<p class="colophon__validation ${specLoad.ok ? "is-ok" : "is-warn"}">${specLoad.ok ? "✓ Structured from the matching spec." : `▲ ${escapeHtml(specLoad.message || "Could not load the matching spec; using declaration-only fallback.")}`}</p>`
				: ""
		}
  </footer>

  <!-- The human view is lovely, but the JSON is still the source of truth. -->
  <details class="raw-json">
    <summary>▾ Peek at the raw JSON</summary>
    <pre><code>${escapeHtml(JSON.stringify(declaration, null, 2))}</code></pre>
  </details>
</article>`;
}
