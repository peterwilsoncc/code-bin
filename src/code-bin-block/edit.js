/**
 * WordPress dependencies
 */
import { __ } from '@wordpress/i18n';
import { InspectorControls, useBlockProps } from '@wordpress/block-editor';
import {
	Button,
	PanelBody,
	RangeControl,
	SelectControl,
	TabPanel,
	ToggleControl,
	VisuallyHidden,
} from '@wordpress/components';
import { code as codeIcon, Icon } from '@wordpress/icons';
import { useEffect, useRef, useState } from '@wordpress/element';
import { useInstanceId, useRefEffect } from '@wordpress/compose';

/**
 * Internal dependencies
 */
import { MAX_CONSOLE_ENTRIES } from './lib/console';
import { scheduleHighlight } from './lib/highlight';
import { createPreview, describeStatus } from './lib/preview';
import useCodeStorage from './lib/use-code-storage';
import useGeneratedAnchor from './lib/use-generated-anchor';
import { getTabHint, onCodeKeyDown } from './lib/tab-indent';
import './editor.scss';

/** @typedef {import('./lib/preview').Code} Code */

const PANELS = [
	{
		name: 'html',
		title: 'HTML',
		language: 'html',
		placeholder: __( 'Write HTML…', 'code-bin' ),
	},
	{
		name: 'css',
		title: 'CSS',
		language: 'css',
		placeholder: __( 'Write CSS…', 'code-bin' ),
	},
	{
		name: 'javascript',
		title: 'JavaScript',
		language: 'javascript',
		placeholder: __( 'Write JavaScript…', 'code-bin' ),
	},
];

/**
 * Title for a code tab, marking tabs that contain code.
 *
 * The icon is decorative (hidden from assistive technology); the visually
 * hidden text gives screen reader users the same information, eg "CSS
 * (contains code)".
 *
 * @param {Object}  props         Props.
 * @param {string}  props.title   Tab title.
 * @param {boolean} props.hasCode Whether the panel contains code.
 * @return {Element} Tab title.
 */
function PanelTabTitle( { title, hasCode } ) {
	if ( ! hasCode ) {
		return title;
	}

	return (
		<>
			{ title }
			<Icon
				icon={ codeIcon }
				size={ 16 }
				className="code-bin__has-code"
			/>
			{ /* A span: buttons may only contain phrasing content. */ }
			<VisuallyHidden as="span">
				{ ' ' }
				{ __( '(contains code)', 'code-bin' ) }
			</VisuallyHidden>
		</>
	);
}

/**
 * Plain text code input with syntax highlighting.
 *
 * A transparent textarea sits on top of a highlighted <pre><code> containing
 * the same text. The markup matches the front end (see render.php & view.js).
 *
 * @param {Object}                  props             Props.
 * @param {string}                  props.language    Language for highlighting.
 * @param {string}                  props.value       Code.
 * @param {(value: string) => void} props.onChange    Change handler.
 * @param {string}                  props.label       Accessible label.
 * @param {string}                  props.placeholder Placeholder.
 * @return {Element} Code input.
 */
function CodeInput( { language, value, onChange, label, placeholder } ) {
	const codeRef = useRef();
	const hintId = useInstanceId( CodeInput, 'code-bin-tab-hint' );

	useEffect( () => {
		scheduleHighlight( codeRef.current?.ownerDocument );
	}, [ value, language ] );

	return (
		<div className="code-bin__editor">
			<pre className="code-bin__code wp-exclude-emoji" aria-hidden="true">
				{ /* A single string child keeps a single text node, which microlighter requires.
				The trailing new line matches the textarea's height when the code ends in a new line. */ }
				<code ref={ codeRef } className={ `language-${ language }` }>
					{ value + '\n' }
				</code>
			</pre>
			<textarea
				className="code-bin__input"
				value={ value }
				onChange={ ( event ) => onChange( event.target.value ) }
				aria-label={ label }
				aria-describedby={ hintId }
				placeholder={ placeholder }
				spellCheck={ false }
				autoCapitalize="off"
				autoComplete="off"
				autoCorrect="off"
			/>
			{ /* Hidden elements can still describe the textarea. Tab is handled in onBlockKeyDown(). */ }
			<span id={ hintId } hidden>
				{ getTabHint() }
			</span>
		</div>
	);
}

/**
 * Handle the arrow keys, Home and End on the code tabs.
 *
 * The block editor's arrow key navigation (writing flow) moves focus between
 * text fields, so it would move focus from a code tab into the code's textarea
 * before TabPanel handles the key. This listener is on the block, below
 * writing flow, so it handles the key first and prevents the default, which
 * writing flow and TabPanel then ignore.
 *
 * @param {KeyboardEvent} event Keydown event.
 */
function onCodeTabKeyDown( event ) {
	if ( event.altKey || event.ctrlKey || event.metaKey ) {
		return;
	}

	const tab = event.target.closest?.( '.code-bin__tabs [role="tab"]' );
	const tablist = tab?.closest( '[role="tablist"]' );
	if ( ! tablist ) {
		return;
	}

	const tabs = [ ...tablist.querySelectorAll( '[role="tab"]' ) ];
	const index = tabs.indexOf( tab );
	const targets = {
		ArrowLeft: tabs[ ( index - 1 + tabs.length ) % tabs.length ],
		ArrowRight: tabs[ ( index + 1 ) % tabs.length ],
		Home: tabs[ 0 ],
		End: tabs[ tabs.length - 1 ],
	};
	const target = targets[ event.key ];
	if ( ! target ) {
		return;
	}

	event.preventDefault();
	target.focus();
	// Selects the tab, as TabPanel selects tabs on click.
	target.click();
}

/**
 * Handle key presses in the block before the block editor does.
 *
 * Runs on the block, below the editor's own arrow key and Tab handling, which
 * ignore key presses that have been handled (`defaultPrevented`).
 *
 * @param {KeyboardEvent} event Keydown event.
 */
function onBlockKeyDown( event ) {
	if ( event.target.closest?.( '.code-bin__input' ) ) {
		onCodeKeyDown( event );
		return;
	}

	onCodeTabKeyDown( event );
}

/**
 * Options for the panel shown first on the front end.
 *
 * "auto" keeps the original behaviour: the first panel containing code.
 */
const DEFAULT_PANEL_OPTIONS = [
	{ value: 'auto', label: __( 'First panel with code', 'code-bin' ) },
	...PANELS.map( ( panel ) => ( {
		value: panel.name,
		label: panel.title,
	} ) ),
];

const OUTPUT_TABS = [
	{ name: 'result', title: __( 'Result', 'code-bin' ) },
	{ name: 'console', title: __( 'Console', 'code-bin' ) },
];

/**
 * Code panel to open first, matching the server's choice in render.php.
 *
 * @param {string} defaultPanel Panel chosen in the inspector, or "auto".
 * @param {Code}   code         Code panels.
 * @return {string} Panel name.
 */
function getInitialPanel( defaultPanel, code ) {
	if ( PANELS.some( ( panel ) => panel.name === defaultPanel ) ) {
		return defaultPanel;
	}

	const withCode = PANELS.find( ( panel ) => code[ panel.name ]?.trim() );
	return withCode ? withCode.name : 'html';
}

/**
 * Live preview of the code with a tab for the JavaScript console.
 *
 * The tabs are hand rolled rather than using TabPanel, which unmounts inactive
 * tabs: the iframe must stay mounted to keep running.
 *
 * @param {Object} props               Props.
 * @param {Code}   props.code          Code panels.
 * @param {number} props.height        Preview height.
 * @param {string} props.defaultOutput Output tab to show first, "result" or "console".
 * @return {Element} Preview.
 */
function Preview( { code, height, defaultOutput } ) {
	const iframeRef = useRef();
	const previewRef = useRef();
	const tabRefs = useRef( {} );
	const codeRef = useRef( code );
	const [ status, setStatus ] = useState( { state: 'ok' } );
	const [ entries, setEntries ] = useState( [] );
	const [ activeTab, setActiveTab ] = useState( defaultOutput );
	const instanceId = useInstanceId( Preview, 'code-bin-output' );

	codeRef.current = code;

	useEffect( () => {
		const preview = createPreview( iframeRef.current, {
			onStatus: setStatus,
			onConsole: ( entry ) =>
				setEntries( ( current ) =>
					[ ...current, entry ].slice( -MAX_CONSOLE_ENTRIES )
				),
			onClear: () => setEntries( [] ),
			// Filterable on the server, see get_preview_styles().
			baseStyles: window.codeBin?.previewStyles || '',
		} );
		previewRef.current = preview;
		preview.run( codeRef.current );

		return () => preview.destroy();
	}, [] );

	useEffect( () => {
		previewRef.current?.update( code );
	}, [ code.html, code.css, code.javascript ] ); // eslint-disable-line react-hooks/exhaustive-deps

	// Follow the setting so changing it in the inspector shows the result.
	useEffect( () => setActiveTab( defaultOutput ), [ defaultOutput ] );

	const message = describeStatus( status );
	const hasErrors = entries.some( ( entry ) => entry.level === 'error' );

	const onTabKeyDown = ( event, index ) => {
		const count = OUTPUT_TABS.length;
		const targets = {
			ArrowLeft: ( index - 1 + count ) % count,
			ArrowRight: ( index + 1 ) % count,
			Home: 0,
			End: count - 1,
		};
		if ( event.key in targets ) {
			event.preventDefault();
			const target = OUTPUT_TABS[ targets[ event.key ] ].name;
			setActiveTab( target );
			tabRefs.current[ target ]?.focus();
		}
	};

	return (
		<div className="code-bin__result">
			<div className="code-bin__toolbar">
				<div
					className="code-bin__tablist"
					role="tablist"
					aria-label={ __( 'Output', 'code-bin' ) }
				>
					{ OUTPUT_TABS.map( ( tab, index ) => (
						<button
							key={ tab.name }
							ref={ ( element ) =>
								( tabRefs.current[ tab.name ] = element )
							}
							type="button"
							role="tab"
							className="code-bin__tab"
							id={ `${ instanceId }-tab-${ tab.name }` }
							aria-controls={ `${ instanceId }-panel-${ tab.name }` }
							aria-selected={ activeTab === tab.name }
							tabIndex={ activeTab === tab.name ? 0 : -1 }
							onClick={ () => setActiveTab( tab.name ) }
							onKeyDown={ ( event ) =>
								onTabKeyDown( event, index )
							}
						>
							{ tab.title }
							{ tab.name === 'console' && entries.length > 0 && (
								<span
									className={ `code-bin__count${
										hasErrors ? ' has-errors' : ''
									}` }
								>
									{ entries.length }
								</span>
							) }
						</button>
					) ) }
				</div>
				<Button
					variant="secondary"
					size="small"
					onClick={ () => previewRef.current?.run( codeRef.current ) }
				>
					{ __( 'Run', 'code-bin' ) }
				</Button>
			</div>
			<div
				className={ `code-bin__status is-${ status.state }` }
				role="status"
				hidden={ ! message }
			>
				{ message }
			</div>
			<div
				className="code-bin__output"
				role="tabpanel"
				id={ `${ instanceId }-panel-result` }
				aria-labelledby={ `${ instanceId }-tab-result` }
				hidden={ activeTab !== 'result' }
			>
				<iframe
					ref={ iframeRef }
					className="code-bin__preview"
					title={ __( 'Code preview', 'code-bin' ) }
					sandbox="allow-scripts"
					style={ { height } }
				/>
			</div>
			<div
				className="code-bin__output"
				role="tabpanel"
				id={ `${ instanceId }-panel-console` }
				aria-labelledby={ `${ instanceId }-tab-console` }
				hidden={ activeTab !== 'console' }
			>
				<div
					className="code-bin__console"
					role="log"
					style={ { height } }
					data-empty={ __(
						'Console messages from the JavaScript will appear here.',
						'code-bin'
					) }
				>
					{ entries.map( ( entry, index ) => (
						<div
							key={ index }
							className={ `code-bin__console-entry is-${ entry.level }` }
						>
							{ entry.text }
						</div>
					) ) }
				</div>
			</div>
		</div>
	);
}

/**
 * Edit component.
 *
 * @param {Object}                       props               Props.
 * @param {Object}                       props.attributes    Block attributes.
 * @param {(attributes: Object) => void} props.setAttributes Attribute setter.
 * @param {string}                       props.clientId      Block client ID.
 * @param {string}                       props.name          Block name.
 * @param {Object}                       props.context       Block context.
 * @return {Element} Element to render.
 */
export default function Edit( {
	attributes,
	setAttributes,
	clientId,
	name,
	context,
} ) {
	const { editable, previewHeight, defaultPanel, defaultOutput, anchor } =
		attributes;

	useGeneratedAnchor( { clientId, name, anchor, setAttributes } );

	const keyboardRef = useRefEffect( ( element ) => {
		element.addEventListener( 'keydown', onBlockKeyDown );
		return () => element.removeEventListener( 'keydown', onBlockKeyDown );
	}, [] );

	// The code is stored in the post's meta, see use-code-storage.js.
	const { code, setCode } = useCodeStorage( {
		attributes,
		setAttributes,
		clientId,
		context,
	} );
	const { html, css, javascript } = code;

	return (
		<>
			<InspectorControls>
				<PanelBody title={ __( 'Settings', 'code-bin' ) }>
					<ToggleControl
						__nextHasNoMarginBottom
						label={ __(
							'Allow visitors to edit the code',
							'code-bin'
						) }
						help={ __(
							'Visitors can experiment with the code on the front end. Their changes are not saved.',
							'code-bin'
						) }
						checked={ editable }
						onChange={ ( value ) =>
							setAttributes( { editable: value } )
						}
					/>
					<RangeControl
						__next40pxDefaultSize
						__nextHasNoMarginBottom
						label={ __( 'Preview height', 'code-bin' ) }
						value={ previewHeight }
						onChange={ ( value ) =>
							setAttributes( { previewHeight: value ?? 300 } )
						}
						min={ 100 }
						max={ 1200 }
						step={ 10 }
					/>
					<SelectControl
						__next40pxDefaultSize
						__nextHasNoMarginBottom
						label={ __( 'Panel shown first', 'code-bin' ) }
						help={ __(
							'The code panel visitors see before they switch tabs.',
							'code-bin'
						) }
						value={ defaultPanel }
						options={ DEFAULT_PANEL_OPTIONS }
						onChange={ ( value ) =>
							setAttributes( { defaultPanel: value } )
						}
					/>
					<SelectControl
						__next40pxDefaultSize
						__nextHasNoMarginBottom
						label={ __( 'Output shown first', 'code-bin' ) }
						help={ __(
							'Whether the preview or the console is open to begin with.',
							'code-bin'
						) }
						value={ defaultOutput }
						options={ OUTPUT_TABS.map( ( tab ) => ( {
							value: tab.name,
							label: tab.title,
						} ) ) }
						onChange={ ( value ) =>
							setAttributes( { defaultOutput: value } )
						}
					/>
				</PanelBody>
			</InspectorControls>
			<div
				{ ...useBlockProps( {
					ref: keyboardRef,
					className: 'code-bin wp-exclude-emoji',
				} ) }
			>
				<TabPanel
					key={ defaultPanel }
					className="code-bin__tabs"
					activeClass="is-active"
					initialTabName={ getInitialPanel( defaultPanel, code ) }
					tabs={ PANELS.map( ( panel ) => ( {
						name: panel.name,
						title: (
							<PanelTabTitle
								title={ panel.title }
								hasCode={ !! code[ panel.name ] }
							/>
						),
					} ) ) }
				>
					{ ( tab ) => {
						const panel = PANELS.find(
							( item ) => item.name === tab.name
						);
						return (
							<CodeInput
								key={ panel.name }
								language={ panel.language }
								value={ code[ panel.name ] }
								onChange={ ( value ) =>
									setCode( panel.name, value )
								}
								label={ panel.title }
								placeholder={ panel.placeholder }
							/>
						);
					} }
				</TabPanel>
				<Preview
					code={ { html, css, javascript } }
					height={ previewHeight }
					defaultOutput={ defaultOutput }
				/>
			</div>
		</>
	);
}
