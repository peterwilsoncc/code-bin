<?php
/**
 * Renders the `code-bin-block/code-bin-block` block on the server.
 *
 * Outputs tabs containing the code as escaped text, followed by a preview
 * iframe. Every tab is shown, even when it contains no code.
 *
 * In feeds, the code and a link to the block on the site are output instead,
 * see render-feed.php.
 *
 * The iframe is rendered with an empty sandbox (scripts disabled) and only the
 * HTML and CSS. The view script adds loop protection to the JavaScript and
 * then re-renders the preview with scripts enabled. This prevents an infinite
 * loop locking up the page before the protection is in place, and gives
 * visitors without JavaScript a static preview.
 *
 * @package CodeBin
 *
 * phpcs:disable WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedVariableFound
 */

defined( 'ABSPATH' ) || exit;

$panels = array(
	'html'       => 'HTML',
	'css'        => 'CSS',
	'javascript' => 'JavaScript',
);

// The code is stored in the post's meta, or in the attributes of older blocks, see inc/meta.php.
$code = \CodeBin\get_block_code( $attributes, $block->context['postId'] ?? null );

if ( '' === trim( implode( '', $code ) ) ) {
	return;
}

$anchor = \CodeBin\get_block_anchor( $attributes, $code );

// Feed readers strip the scripts and most of the markup, see render-feed.php.
if ( is_feed() ) {
	require __DIR__ . '/render-feed.php';
	return;
}

$preview_height = isset( $attributes['previewHeight'] ) ? absint( $attributes['previewHeight'] ) : 300;
$editable       = ! empty( $attributes['editable'] );

$preview_styles = \CodeBin\get_preview_styles();

$srcdoc  = '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">';
$srcdoc .= '<meta name="color-scheme" content="light">' . \CodeBin\get_preview_styles_element( $preview_styles );
if ( '' !== trim( $code['css'] ) ) {
	$srcdoc .= '<style>' . $code['css'] . '</style>';
}
$srcdoc .= '</head><body>' . $code['html'] . '</body></html>';

/*
 * Show the panel chosen in the editor, falling back to the first panel
 * containing code. An unknown value, including the default "auto", falls
 * back the same way, so blocks saved before the setting existed are
 * unaffected.
 */
$default_panel = isset( $attributes['defaultPanel'] ) ? (string) $attributes['defaultPanel'] : 'auto';

if ( isset( $panels[ $default_panel ] ) ) {
	$active_panel = $default_panel;
} else {
	$active_panel = 'html';
	foreach ( $panels as $panel => $label ) {
		if ( '' !== trim( $code[ $panel ] ) ) {
			$active_panel = $panel;
			break;
		}
	}
}

// Show the result or the console first, as chosen in the editor.
$active_output = ( isset( $attributes['defaultOutput'] ) && 'console' === $attributes['defaultOutput'] ) ? 'console' : 'result';

$id_prefix = wp_unique_id( 'code-bin-' );

$extra_attributes = array(
	'class'                  => 'code-bin wp-exclude-emoji',
	'data-code-bin-editable' => $editable ? 'true' : 'false',
);
if ( '' !== trim( $preview_styles ) ) {
	/*
	 * get_block_wrapper_attributes() escapes with esc_attr(), which doesn't
	 * encode entities that are already encoded: `&amp;` in the styles would be
	 * decoded to `&` by the browser. Encoding every `&` first means esc_attr()
	 * leaves them as `&amp;` and the browser decodes them to the exact styles.
	 */
	$extra_attributes['data-code-bin-preview-styles'] = str_replace( '&', '&amp;', $preview_styles );
}
// Saved anchors are output by the anchor block support.
if ( ! \CodeBin\has_saved_anchor( $attributes ) && \CodeBin\reserve_block_anchor( $anchor ) ) {
	$extra_attributes['id'] = $anchor;
}

$wrapper_attributes = get_block_wrapper_attributes( $extra_attributes );
?>
<div <?php echo $wrapper_attributes; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped by core. ?>>
	<div class="code-bin__tablist" role="tablist" aria-label="<?php esc_attr_e( 'Code', 'code-bin' ); ?>">
		<?php foreach ( $panels as $panel => $label ) : ?>
			<button
				type="button"
				role="tab"
				class="code-bin__tab"
				id="<?php echo esc_attr( "{$id_prefix}-tab-{$panel}" ); ?>"
				aria-controls="<?php echo esc_attr( "{$id_prefix}-panel-{$panel}" ); ?>"
				aria-selected="<?php echo $panel === $active_panel ? 'true' : 'false'; ?>"
				tabindex="<?php echo $panel === $active_panel ? '0' : '-1'; ?>"
			><?php echo esc_html( $label ); ?></button>
		<?php endforeach; ?>
	</div>
	<?php foreach ( $panels as $panel => $label ) : ?>
		<div
			class="code-bin__panel"
			role="tabpanel"
			id="<?php echo esc_attr( "{$id_prefix}-panel-{$panel}" ); ?>"
			aria-labelledby="<?php echo esc_attr( "{$id_prefix}-tab-{$panel}" ); ?>"
			data-panel="<?php echo esc_attr( $panel ); ?>"
			data-label="<?php echo esc_attr( $label ); ?>"
			<?php echo $panel === $active_panel ? '' : 'hidden'; ?>
		>
			<div class="code-bin__editor">
				<?php
				/* translators: %s: Language name, eg CSS. */
				$empty_text = sprintf( __( 'No %s', 'code-bin' ), $label );
				?>
				<pre class="code-bin__code wp-exclude-emoji"><code class="language-<?php echo esc_attr( $panel ); ?>" data-empty="<?php echo esc_attr( $empty_text ); ?>"><?php echo code_bin_escape_code( $code[ $panel ] ); ?></code></pre>
			</div>
		</div>
	<?php endforeach; ?>
	<div class="code-bin__result">
		<div class="code-bin__toolbar">
			<div class="code-bin__tablist" role="tablist" aria-label="<?php esc_attr_e( 'Output', 'code-bin' ); ?>">
				<button
					type="button"
					role="tab"
					class="code-bin__tab"
					id="<?php echo esc_attr( "{$id_prefix}-tab-result" ); ?>"
					aria-controls="<?php echo esc_attr( "{$id_prefix}-panel-result" ); ?>"
					aria-selected="<?php echo 'result' === $active_output ? 'true' : 'false'; ?>"
					tabindex="<?php echo 'result' === $active_output ? '0' : '-1'; ?>"
				><?php esc_html_e( 'Result', 'code-bin' ); ?></button>
				<button
					type="button"
					role="tab"
					class="code-bin__tab"
					id="<?php echo esc_attr( "{$id_prefix}-tab-console" ); ?>"
					aria-controls="<?php echo esc_attr( "{$id_prefix}-panel-console" ); ?>"
					aria-selected="<?php echo 'console' === $active_output ? 'true' : 'false'; ?>"
					tabindex="<?php echo 'console' === $active_output ? '0' : '-1'; ?>"
				><?php esc_html_e( 'Console', 'code-bin' ); ?> <span class="code-bin__count" hidden></span></button>
			</div>
		</div>
		<div class="code-bin__status" role="status" hidden></div>
		<div
			class="code-bin__output"
			role="tabpanel"
			id="<?php echo esc_attr( "{$id_prefix}-panel-result" ); ?>"
			aria-labelledby="<?php echo esc_attr( "{$id_prefix}-tab-result" ); ?>"
			<?php echo 'result' === $active_output ? '' : 'hidden'; ?>
		>
			<iframe
				class="code-bin__preview"
				title="<?php esc_attr_e( 'Code preview', 'code-bin' ); ?>"
				sandbox=""
				style="height: <?php echo esc_attr( $preview_height ); ?>px"
				srcdoc="<?php echo code_bin_escape_code( $srcdoc ); ?>"
			></iframe>
		</div>
		<div
			class="code-bin__output"
			role="tabpanel"
			id="<?php echo esc_attr( "{$id_prefix}-panel-console" ); ?>"
			aria-labelledby="<?php echo esc_attr( "{$id_prefix}-tab-console" ); ?>"
			<?php echo 'console' === $active_output ? '' : 'hidden'; ?>
		>
			<div
				class="code-bin__console"
				role="log"
				style="height: <?php echo esc_attr( $preview_height ); ?>px"
				data-empty="<?php esc_attr_e( 'Console messages from the JavaScript will appear here.', 'code-bin' ); ?>"
			></div>
		</div>
	</div>
</div>
