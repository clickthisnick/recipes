import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../main.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/app.css', import.meta.url), 'utf8');

test('main.html keeps iOS Safari zoom, viewport-fit, and a 16px-or-larger search field', () => {
    assert.match(html, /width=device-width/);
    assert.match(html, /initial-scale=1/);
    assert.match(html, /viewport-fit=cover/);
    assert.equal(/user-scalable\s*=\s*no/i.test(html), false);
    assert.equal(/maximum-scale\s*=\s*1/i.test(html), false);
    assert.match(css, /touch-action:\s*manipulation/);
    assert.match(css, /env\(safe-area-inset-bottom/);
    assert.match(css, /\.search-input\s*\{[^}]*font-size:\s*24px/s);
    assert.equal(/100vh/.test(css), false);
    assert.match(css, /\.nutrition-serving-btn\s*\{[^}]*height:\s*44px/s);
    assert.match(css, /\.nutrition-serving-btn\s*\{[^}]*width:\s*44px/s);
    assert.match(css, /\.nutrition-url-choice button\s*\{[^}]*min-block-size:\s*44px/s);
    assert.match(css, /\.nutrition-group-toggle\s*\{[^}]*min-block-size:\s*44px/s);
    assert.match(css, /\.nutrition-group-chevron\s*\{[^}]*min-block-size:\s*44px/s);
    const js = readFileSync(new URL('../src/file.js', import.meta.url), 'utf8');
    assert.equal(/const audio = createAlarmAudio\(\)/.test(js), false);
    assert.match(js, /function getAudio\(\)/);
    assert.match(css, /\.nutrition-trash-btn\s*\{[^}]*color:\s*#ef4444/s);
    assert.match(css, /\.cook-undo\s*\{[^}]*font-size:\s*16px/s);
    assert.match(css, /\.cook-undo\s*\{[^}]*min-block-size:\s*44px/s);
    assert.match(css, /\.cook-more-btn\s*\{[^}]*width:\s*44px/s);
    assert.match(css, /\.cook-top-bar \.start-over-btn\.back-top[\s\S]*?min-block-size:\s*44px/);
    assert.match(css, /\.cook-top-bar \.start-over-btn\.back-top[\s\S]*?font-size:\s*16px/);
    assert.match(css, /\.cook-log-btn\s*\{[^}]*min-block-size:\s*44px/s);
    assert.match(css, /\.cook-log-btn\s*\{[^}]*font-size:\s*16px/s);
    assert.match(css, /\.volume-equivalent-toggle label\s*\{[^}]*min-block-size:\s*44px/s);
    assert.match(css, /\.volume-equivalent-toggle label\s*\{[^}]*font-size:\s*16px/s);
});
