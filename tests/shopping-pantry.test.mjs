import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('shopping pantry staples toggle, collapse, persist, and clear checked items', async () => {
    const storage = memoryStorage({
        'recipe-app-state': JSON.stringify({
            selectedRecipeIds: ['goodles-noodles'],
            screen: 'shopping',
        }),
    });
    const { document } = await loadApp(storage);

    const pantry = document.querySelector('[data-testid="pantry-staples"]');
    assert.ok(pantry);
    assert.equal(pantry.hasAttribute('open'), false);
    assert.match(pantry.querySelector('summary').textContent, /Pantry staples \(\d+\)/);
    assert.match(pantry.textContent, /Water/);
    assert.equal(
        [...document.querySelectorAll('.shopping-item')].some((panel) => /Water/.test(panel.textContent)),
        false,
    );

    const clearBtn = document.querySelector('[data-testid="clear-checked"]');
    assert.equal(clearBtn.hidden, true);

    const item = document.querySelector('.shopping-item');
    assert.ok(item);
    item.click();
    assert.equal(item.classList.contains('completed'), true);
    assert.equal(clearBtn.hidden, false);
    clearBtn.click();
    assert.equal(document.querySelector('.shopping-item').classList.contains('completed'), false);
    assert.equal(clearBtn.hidden, true);

    item.click();
    const stapleName = item.querySelector('.pantry-toggle').getAttribute('aria-label').replace(/^Mark /, '').replace(/ as pantry staple$/, '');
    item.querySelector('.pantry-toggle').click();
    const moved = document.querySelector('[data-testid="pantry-staples"]');
    assert.match(moved.textContent, new RegExp(stapleName));
    assert.equal(
        [...document.querySelectorAll('.shopping-item')].some((panel) => panel.textContent.includes(stapleName)),
        false,
    );
    assert.equal(JSON.parse(storage.getItem('recipe-pantry-staples')).includes(stapleName), true);
    assert.equal(document.querySelector('[data-testid="clear-checked"]').hidden, true);

    [...document.querySelectorAll('button')].find((button) => /Back/.test(button.textContent)).click();
    document.querySelector('[data-testid="go-shopping"]').click();
    const restored = document.querySelector('[data-testid="pantry-staples"]');
    assert.match(restored.textContent, new RegExp(stapleName));

    restored.setAttribute('open', '');
    restored.querySelector(`[aria-label="Move ${stapleName} back to the shopping list"]`).click();
    const afterUnmark = document.querySelector('[data-testid="pantry-staples"]');
    assert.equal(afterUnmark.hasAttribute('open'), true);
    assert.equal(
        [...document.querySelectorAll('.shopping-item')].some((panel) => panel.textContent.includes(stapleName)),
        true,
    );
    assert.equal(JSON.parse(storage.getItem('recipe-pantry-staples')).includes(stapleName), false);
});
