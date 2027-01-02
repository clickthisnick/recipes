import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const CSP = "default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'";

test('pages ship a tight CSP and the recipe app can install for offline use', () => {
    const pages = [
        'main.html',
        'index.html',
        'tracker.html',
        'dist/main.html',
        'waterIntake.html',
        'meatTemp.html',
        'expirationCalculator.html',
        'groceryList.html',
        'cordSlicer.html',
        'frozenFood.html',
        'eatThis.html',
    ];
    for (const page of pages) {
        const html = readFileSync(resolve(page), 'utf8');
        assert.match(html, new RegExp(CSP.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
        assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)/);
        assert.doesNotMatch(html, /<style[\s>]/);
    }

    const main = readFileSync(resolve('main.html'), 'utf8');
    assert.match(main, /rel="manifest"/);
    assert.match(main, /manifest\.webmanifest/);
    assert.match(main, /default-src 'self'; script-src 'self'/);

    const manifest = JSON.parse(readFileSync(resolve('manifest.webmanifest'), 'utf8'));
    assert.equal(manifest.start_url, './main.html');
    assert.equal(manifest.display, 'standalone');

    const worker = readFileSync(resolve('sw.js'), 'utf8');
    assert.match(worker, /recipes-shell-v2/);
    assert.match(worker, /\.\/main\.html/);
    assert.match(worker, /\.\/src\/file\.js/);
    assert.match(worker, /ignoreSearch: true/);

    const app = readFileSync(resolve('src/file.js'), 'utf8');
    assert.match(app, /registerOffline/);
});
