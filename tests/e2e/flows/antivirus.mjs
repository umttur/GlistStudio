// Microsoft Defender and the Glist folder, which is Windows' alone: the server's answers are stood in
// for, so that what the window makes of them is checked anywhere. After a build a notice offers to
// exclude the folder; the question names the folder and shows the command; saying no when Windows asks
// changes nothing; Settings > Build says how it stands and undoes it. Elsewhere the page says nothing.
import { e2e, glistApp } from '../common.mjs';

await e2e({
  setup: (w) => { glistApp(w, 'GuardApp'); },
  // Puts the stand-ins on window.glistAPI as the page makes it.
  init: () => {
    const guard = { folder: 'C:\\dev\\glist', excluded: false, possible: true, defender: true, others: [], command: "Add-MpPreference -ExclusionPath 'C:\\dev\\glist'" };
    const asked = [];
    const answers = [{ success: false, cancelled: true, message: 'Windows was not given permission.' }];
    Object.assign(window, { guard, asked });
    let api;
    Object.defineProperty(window, 'glistAPI', {
      configurable: true,
      get: () => api,
      set: (made) => {
        api = made;
        if (window.sessionStorage.getItem('elsewhere')) return;
        api.antivirusStatus = async () => ({ ...guard });
        api.buildProject = async () => ({ success: true, message: 'Build completed successfully.' });
        api.setAntivirusExclusion = async (exclude) => {
          asked.push(exclude);
          const answer = answers.shift() ?? { success: true, cancelled: false, message: '' };
          if (answer.success) guard.excluded = exclude;
          return answer;
        };
      },
    });
  },
}, async (t) => {
  const { page } = t;
  const notices = () => page.locator('.notice').allInnerTexts();
  const state = () => page.locator('#antivirus-state').innerText();
  const question = page.locator('dialog.confirm-dialog[open]');
  const asked = () => page.evaluate(() => window.asked.join());

  await t.openProject('GuardApp');
  t.check('nothing is said before a build', !(await notices()).some((text) => /Defender/.test(text)));
  await page.click('#build-project');
  await t.eventually('after one, the folder can be excluded', notices, (texts) => texts.some((text) => /Defender may be slowing builds down/.test(text)));
  await t.shoot('offer');
  await page.locator('.notice button', { hasText: 'Exclude the Glist Folder' }).click();
  await question.waitFor();
  const words = await question.innerText();
  t.check('the question names the folder, what is given up and the command', words.includes('leave C:\\dev\\glist alone') && words.includes('from people you trust')
    && words.includes("Add-MpPreference -ExclusionPath 'C:\\dev\\glist'"), words);
  await t.shoot('question');
  await question.locator('button', { hasText: 'Exclude the Glist Folder' }).click();
  await t.eventually('no to Windows leaves it as it was', notices, (texts) => texts.some((text) => /was not excluded/.test(text) && /not given permission/.test(text)));

  await page.click('#open-settings');
  await page.locator('.settings-tab[data-page="build"]').click();
  await t.eventually('Settings says how it stands', state, (text) => /reads every file a build writes/.test(text) && text.includes('C:\\dev\\glist'));
  await t.shoot('settings');
  await page.click('#antivirus-exclude');
  await question.locator('button', { hasText: 'Cancel' }).click();
  t.check('Cancel asks Windows nothing', await asked() === 'true', await asked());
  await page.click('#antivirus-exclude');
  await question.locator('button', { hasText: 'Exclude the Glist Folder' }).click();
  await t.eventually('excluded, it says so', state, (text) => /leaves C:\\dev\\glist alone/.test(text));
  t.check('with nothing left to copy', await page.locator('#antivirus-copy').isHidden());
  await page.click('#antivirus-exclude');
  await t.eventually('and undoes it without a question', state, (text) => /reads every file a build writes/.test(text));
  t.check('each asked once', await asked() === 'true,true,false', await asked());

  await page.evaluate(() => { Object.assign(window.guard, { defender: false, others: ['Avast Antivirus'] }); });
  await page.locator('.settings-tab[data-page="build"]').click();
  await t.eventually('another antivirus program is named instead', state, (text) => /Avast Antivirus is the antivirus program here/.test(text));
  t.check('with nothing to press', await page.locator('#antivirus-exclude').isHidden() && await page.locator('#antivirus-copy').isHidden());

  await page.evaluate(() => window.sessionStorage.setItem('elsewhere', '1'));
  await t.load();
  await page.click('#open-settings');
  await page.locator('.settings-tab[data-page="build"]').click();
  await page.locator('#auto-configure').waitFor();
  await page.evaluate(() => window.glistAPI.antivirusStatus());
  t.check('and there is no such setting outside Windows', await page.locator('#antivirus-settings').isHidden());
});
