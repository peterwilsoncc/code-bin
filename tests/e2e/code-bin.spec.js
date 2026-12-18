/**
 * WordPress dependencies
 */
const { test, expect } = require( '@wordpress/e2e-test-utils-playwright' );

/**
 * Internal dependencies
 */
const { createCodeBin, getBlock, getConsole } = require( './utils/code-bin' );

test.describe( 'Code Bin', () => {
	test.afterEach( async ( { requestUtils } ) => {
		await requestUtils.deleteAllPosts( 'code-bins' );
	} );

	test( 'creates a code bin and shows it on the site', async ( {
		admin,
		editor,
		page,
	} ) => {
		await admin.createNewPost( {
			postType: 'code_bin',
			title: 'E2E code bin',
		} );

		// The post type's template adds the block.
		await editor.canvas
			.getByRole( 'textbox', { name: 'HTML', exact: true } )
			.fill( '<p class="greeting">Hello from the code bin</p>' );

		await expect(
			editor.canvas
				.locator( 'iframe.code-bin__preview' )
				.contentFrame()
				.locator( '.greeting' ),
			'The editor should preview the HTML.'
		).toHaveText( 'Hello from the code bin' );

		const postId = await editor.publishPost();
		await page.goto( `/?post_type=code_bin&p=${ postId }` );

		const block = page.locator( '.wp-block-code-bin-block-code-bin-block' );
		await expect(
			block.locator( 'code.language-html' ),
			'The site should show the code.'
		).toHaveText( '<p class="greeting">Hello from the code bin</p>' );
		await expect(
			block
				.locator( 'iframe.code-bin__preview' )
				.contentFrame()
				.locator( '.greeting' ),
			'The site should preview the HTML.'
		).toHaveText( 'Hello from the code bin' );
	} );

	test.describe( 'panel shown first', () => {
		const code = {
			css: 'p { color: red; }',
			javascript: 'console.log( "Hello" );',
		};

		/**
		 * Get the name of the selected tab in a tab list.
		 *
		 * @param {Object} block Block locator.
		 * @param {string} label Tab list's accessible name: Code or Output.
		 * @return {Object} Locator for the selected tab.
		 */
		function selectedTab( block, label ) {
			return block
				.getByRole( 'tablist', { name: label } )
				.getByRole( 'tab', { selected: true } );
		}

		test( 'defaults to the first panel containing code', async ( {
			page,
			requestUtils,
		} ) => {
			const { link } = await createCodeBin( requestUtils, code );
			await page.goto( link );

			const block = getBlock( page );
			await expect(
				selectedTab( block, 'Code' ),
				'There is no HTML, so the CSS is shown.'
			).toHaveText( 'CSS' );
			await expect( selectedTab( block, 'Output' ) ).toHaveText(
				'Result'
			);
		} );

		test( 'shows the chosen panel and output', async ( {
			page,
			requestUtils,
		} ) => {
			const { link } = await createCodeBin( requestUtils, {
				...code,
				html: '<p>Hello</p>',
				defaultPanel: 'javascript',
				defaultOutput: 'console',
			} );
			await page.goto( link );

			const block = getBlock( page );
			await expect( selectedTab( block, 'Code' ) ).toHaveText(
				'JavaScript'
			);
			await expect( selectedTab( block, 'Output' ) ).toHaveText(
				/^Console/
			);
			await expect( getConsole( block ) ).toBeVisible();
		} );

		test( 'shows a chosen panel that has no code', async ( {
			page,
			requestUtils,
		} ) => {
			const { link } = await createCodeBin( requestUtils, {
				...code,
				defaultPanel: 'html',
			} );
			await page.goto( link );

			const block = getBlock( page );
			await expect( selectedTab( block, 'Code' ) ).toHaveText( 'HTML' );
			await expect(
				block.locator( 'code.language-html' ),
				'The empty panel says so.'
			).toBeEmpty();
		} );

		test( 'defaults for a block saved before the setting existed', async ( {
			page,
			requestUtils,
		} ) => {
			// Pre-1.5.0: the code is in the block's attributes, not the meta.
			const { link } = await createCodeBin(
				requestUtils,
				code,
				{},
				{ legacy: true }
			);
			await page.goto( link );

			const block = getBlock( page );
			await expect(
				selectedTab( block, 'Code' ),
				'There is no HTML, so the CSS is shown.'
			).toHaveText( 'CSS' );
			await expect( selectedTab( block, 'Output' ) ).toHaveText(
				'Result'
			);
		} );

		test( 'falls back when the value is not a panel', async ( {
			page,
			requestUtils,
		} ) => {
			const { link } = await createCodeBin( requestUtils, {
				...code,
				defaultPanel: 'nonsense',
				defaultOutput: 'nonsense',
			} );
			await page.goto( link );

			const block = getBlock( page );
			await expect( selectedTab( block, 'Code' ) ).toHaveText( 'CSS' );
			await expect( selectedTab( block, 'Output' ) ).toHaveText(
				'Result'
			);
		} );
	} );
} );
