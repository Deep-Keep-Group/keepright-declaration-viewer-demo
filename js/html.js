/**
 * Escape text before it goes into the viewer's HTML.
 *
 * Declarations can contain whatever a person typed into a form, including
 * angle brackets and quotes and other tiny gremlins. The viewer builds HTML
 * strings directly to stay dependency-free, so we escape first and ask
 * questions later.
 */
export function escapeHtml(value) {
	return String(value ?? "")
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&#39;");
}
