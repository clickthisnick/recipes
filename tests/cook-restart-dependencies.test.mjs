import assert from "node:assert/strict";
import test from "node:test";
import { loadApp, memoryStorage } from "./load-app.mjs";

test("lentil labels wait for portioning, timers appear once, and Cook mode can restart", async () => {
    const storage = memoryStorage();
    const { document } = await loadApp(storage);
    const app = await import("../src/file.js");
    const el = (id) => document.querySelector(`[data-testid="${id}"]`);
    const click = (id) => {
        assert.ok(el(id), id);
        el(id).click();
    };

    const variants = [];
    for (const scale of [1, 3])
        variants.push(
            app.recipeById("ing-black-lentils-induction").stepsByScale[scale],
        );
    variants.push(app.recipeById("ing-black-lentils-induction-130g").steps);
    variants.push(app.recipeById("ing-black-lentils-gas").steps);
    for (const steps of variants) {
        const portion = steps.find((step) => step.text.startsWith("Portion "));
        const label = steps.find((step) => step.text.startsWith("Label:"));
        assert.ok(portion);
        assert.ok(label);
        const cool = steps.find((step) => step.text === "Let portioned lentils cool before refrigerating");
        assert.ok(cool);
        assert.equal(cool.type, "timer");
        assert.equal(cool.durationSeconds, 600);
        assert.equal(steps.indexOf(cool), steps.indexOf(portion) + 1);
        assert.deepEqual(cool.waitForIds, [portion.id]);
        assert.ok(cool.ingredients.length > 0);
        assert.deepEqual(label.waitForIds, [portion.id, cool.id]);
        assert.ok(portion.ingredients.length > 0);
    }
    const id = "ing-black-lentils-induction";
    click(`recipe-${id}`);
    click(`remove-serving-${id}`);
    click("start-cooking");
    assert.equal(app.getServings(id), 1);
    const steps = app.recipeById(id).stepsByScale[1];
    const stepPanel = (prefix) => {
        const step = steps.find((s) => s.text.startsWith(prefix));
        assert.ok(step, prefix);
        return document.getElementById(`step-${step.id}`);
    };
    const skipTimer = (p) => {
        for (let n = 0; n < 3; n++) p.click();
        assert.equal(p.classList.contains("skipped"), true, p.textContent);
    };
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    const advanceUntil = async (target) => {
        await settle();
        for (let n = 0; n < 30; n++) {
            let progressed = false;
            for (const p of document.querySelectorAll(
                '#app .panel[id^="step-"]',
            )) {
                if (p === target) {
                    if (p.classList.contains("step-locked")) break;
                    return;
                }
                if (
                    p.matches(
                        ".sound-check-btn, .step-locked, .completed, .skipped, .container-step, .info-step",
                    )
                )
                    continue;
                if (p.classList.contains("cook-feedback")) {
                    for (const group of p.querySelectorAll(".cook-feedback-options")) group.querySelector("button").click();
                } else p.click();
                if (p.classList.contains("timer")) skipTimer(p);
                await settle();
                progressed = true;
                break;
            }
            if (!progressed) break;
        }
        assert.fail(`Could not advance: ${target.textContent}`);
    };

    const label = stepPanel("Label:");
    assert.equal(label.classList.contains("step-locked"), true);
    label.click();
    assert.equal(label.classList.contains("completed"), false);

    assert.deepEqual(
        [...document.querySelectorAll(".cook-section > h2")].map((heading) => heading.textContent),
        ["Next steps", "Timers", "Future steps (11)", "Completed (0)"],
    );
    assert.ok(el("cook-section-future").contains(label));
    assert.equal(label.getAttribute("aria-disabled"), "true");
    assert.ok(el("cook-section-next").contains(document.querySelector(".container-step")));

    const cook = stepPanel("Cook lentils");
    assert.ok(el("cook-section-future").contains(cook));
    await advanceUntil(cook);
    assert.ok(el("cook-section-next").contains(cook));
    cook.click();
    assert.ok(cook.classList.contains("timer"));
    assert.ok(el("cook-section-timers").contains(cook));
    assert.equal(document.querySelectorAll("#" + cook.id).length, 1);
    assert.equal(document.getElementById("cook-timer-bar"), null);
    assert.equal(cook.querySelectorAll("button").length, 0);
    assert.match(cook.querySelector('[data-testid="timer-left"]').textContent, /^\d+:\d{2}$/);
    assert.match(cook.querySelector('.timer-card-text').textContent, /^Cook lentils/);
    assert.equal(
        [...document.querySelectorAll("#app *")].filter((p) =>
            [...p.childNodes].some(
                (n) => n.nodeType === 3 && /Cook lentils/.test(n.textContent),
            ),
        ).length,
        1,
    );
    assert.equal(document.querySelectorAll('[data-testid="cook-timers-hint"]').length, 1);
    assert.equal(el("cook-timers-hint").textContent, "Tap a timer 3× to skip");
    assert.ok(el("cook-section-timers").contains(el("cook-timers-hint")));
    assert.doesNotMatch(cook.textContent, /tap 3×|skip:/i);
    skipTimer(cook);
    assert.equal(cook.hidden, true);
    click("cook-undo");
    assert.equal(stepPanel("Cook lentils").classList.contains("timer"), true);
    click("cook-undo");
    assert.equal(stepPanel("Cook lentils").hidden, false);
    assert.ok(el("cook-section-next").contains(stepPanel("Cook lentils")));
    stepPanel("Cook lentils").click();
    assert.ok(el("cook-section-timers").contains(stepPanel("Cook lentils")));
    skipTimer(stepPanel("Cook lentils"));

    const portion = stepPanel("Portion ");
    const currentLabel = stepPanel("Label:");
    await advanceUntil(portion);
    assert.equal(currentLabel.classList.contains("step-locked"), true);
    currentLabel.click();
    assert.equal(currentLabel.classList.contains("completed"), false);
    assert.ok(el("cook-section-future").contains(currentLabel));
    portion.click();
    await settle();
    assert.ok(el("cook-section-future").contains(currentLabel));
    const fridgeCool = stepPanel("Let portioned lentils cool");
    assert.ok(el("cook-section-next").contains(fridgeCool));
    fridgeCool.click();
    assert.ok(el("cook-section-timers").contains(fridgeCool));
    assert.ok(el("cook-section-future").contains(currentLabel));
    skipTimer(fridgeCool);
    assert.ok(el("cook-section-next").contains(currentLabel));
    click("cook-undo");
    assert.ok(el("cook-section-timers").contains(stepPanel("Let portioned lentils cool")));
    assert.ok(el("cook-section-future").contains(stepPanel("Label:")));
    click("cook-undo");
    assert.ok(el("cook-section-next").contains(stepPanel("Let portioned lentils cool")));
    {
    const fresh = stepPanel("Let portioned lentils cool");
    fresh.click();
    skipTimer(fresh);
    }
    await settle();
    assert.ok(el("cook-section-next").contains(stepPanel("Label:")));
    assert.equal(currentLabel.classList.contains("step-locked"), false);
    const readyLabel = stepPanel("Label:");
    readyLabel.click();
    assert.equal(readyLabel.classList.contains("completed"), true);
    assert.equal(el("cook-undo").disabled, false);

    // Restart once after completing the label, then check a running timer is cleared too.
    const selected = JSON.parse(
        storage.getItem("recipe-app-state"),
    ).selectedRecipeIds;
    click("cook-restart");
    assert.ok(el("cook-restart-dialog").contains(el("cook-restart-cancel")));
    click("cook-restart-cancel");
    assert.equal(el("cook-restart-dialog"), null);
    assert.equal(stepPanel("Label:").classList.contains("completed"), true);

    click("cook-restart");
    click("cook-restart-confirm");
    assert.equal(el("cook-restart-dialog"), null);

    const cookAgain = stepPanel("Cook lentils");
    await advanceUntil(cookAgain);
    cookAgain.click();
    assert.ok(cookAgain.classList.contains("timer"));
    click("cook-restart");
    click("cook-restart-cancel");
    assert.ok(cookAgain.classList.contains("timer"));
    assert.ok(el("cook-section-timers").contains(cookAgain));

    click("cook-restart");
    click("cook-restart-confirm");
    assert.deepEqual(
        app.getSelectedRecipes().map((r) => r.id),
        [id],
    );
    assert.equal(app.getServings(id), 1);
    assert.equal(el(`cook-servings-${id}`).textContent, "×1");
    assert.equal(
        document.querySelectorAll(
            "#app .panel.completed, #app .panel.skipped, #app .panel.timer, #app .panel.ringing",
        ).length,
        0,
    );
    assert.equal(el("cook-section-timers").querySelector(".panel"), null);
    assert.ok(el("cook-section-future").contains(stepPanel("Label:")));
    assert.equal(el("cook-undo").disabled, true);
    assert.equal(stepPanel("Label:").classList.contains("step-locked"), true);
    const saved = JSON.parse(storage.getItem("recipe-app-state"));
    assert.deepEqual(saved.cookingDone, []);
    assert.deepEqual(saved.cookingSkipped, []);
    assert.deepEqual(saved.cookingUndo, []);
    assert.deepEqual(saved.cookingTimers, {});
    assert.deepEqual(saved.selectedRecipeIds, selected);
});
