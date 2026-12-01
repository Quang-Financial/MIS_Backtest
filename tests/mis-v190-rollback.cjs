const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { createServer } = require('node:http');
const { resolve, extname, sep } = require('node:path');
const { chromium } = require('playwright');
const { setup } = require('./v180-browser.cjs');

const [oldPath, newPath] = process.argv.slice(2);
assert.ok(oldPath && newPath, 'Pass the verified old and new dist directories.');
const oldRoot = resolve(oldPath);
const newRoot = resolve(newPath);
const oldCache = 'mis-shell-workspace-v181-release';
const newCache = 'mis-shell-workspace-v190-release';
const origin = 'http://127.0.0.1:8765';
const mime = { '.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json',
  '.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json' };

async function exercise(browser, viewport) {
  let root = oldRoot;
  const server = createServer(async (request, response) => {
    const pathname = new URL(request.url, origin).pathname;
    const file = resolve(root, '.'+(pathname==='/'?'/index.html':pathname));
    try {
      assert.ok(file.startsWith(root+sep));
      const body = await readFile(file);
      response.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream',
        'Cache-Control':'no-store'});
      response.end(body);
    } catch { response.writeHead(404).end(); }
  });
  await new Promise((done, fail) => {
    server.on('error',fail);
    server.listen(8765,'127.0.0.1',done);
  });
  const context = await browser.newContext({ viewport });
  await setup(context);
  const result = { viewport };
  async function activate(directory, cache, retired) {
    root = directory;
    const page = await context.newPage();
    try {
      await page.goto(origin+'/index.html');
      await page.waitForFunction(async () => Boolean((await navigator.serviceWorker.getRegistration())?.active));
      await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration()).update(); });
      await page.waitForFunction(async expected => {
        const registration = await navigator.serviceWorker.getRegistration();
        return Boolean(registration?.waiting) || (await caches.keys()).includes(expected) &&
          navigator.serviceWorker.controller === registration?.active;
      },cache);
      await page.evaluate(async () => {
        (await navigator.serviceWorker.getRegistration()).waiting?.postMessage('MIS_ACTIVATE');
      });
      await page.waitForFunction(async ({ cache, retired }) => {
        const registration = await navigator.serviceWorker.getRegistration();
        const keys = await caches.keys();
        return keys.includes(cache) && !keys.includes(retired) && Boolean(registration?.active) &&
          navigator.serviceWorker.controller === registration.active;
      },{ cache,retired });
    } finally { await page.close(); }
  }
  async function pageAt(route, operation) {
    const page = await context.newPage();
    try {
      await page.goto(origin+route);
      return await operation(page);
    } finally { await page.close(); }
  }
  async function research(page, name) {
    await page.locator('#workspace-tools').getByRole('button',{name}).click();
    return page.frameLocator('iframe[title="'+name+'"]');
  }
  async function legacyData(page) {
    return page.evaluate(async () => ({
      draft:localStorage.getItem('mis-strategy-v181:BTC'),
      selection:localStorage.getItem('mis-v181-observation:BTC'),
      snapshot:await pinnedResearchSnapshot('BTC')
    }));
  }
  try {
    await activate(oldRoot,oldCache,newCache);
    const original = await pageAt('/index.html#research', async page => {
      await page.evaluate(async () => {
        const draft = MISStrategy.read('BTC');
        draft.flex.threshold=62;
        MISStrategy.save('BTC',draft);
        localStorage.setItem('mis-v181-observation:BTC','original-choice');
        await pinnedResearchSnapshot('BTC',{snapshotId:'legacy-snapshot'});
      });
      const auto = await research(page,'Auto Research');
      await page.waitForFunction(() =>
        typeof document.querySelector('iframe[title="Auto Research"]')?.contentWindow?.autoStore === 'function');
      await auto.locator('body').evaluate(async () => {
        const data={coin:'BTC',mode:'A',version:'legacy-fixture',done:1,selected:[],all:[],results:[],
          provenance:{runId:'legacy-report'}};
        await autoStore(data);
      });
      return legacyData(page);
    });
    await activate(newRoot,newCache,oldCache);
    const newer = await pageAt('/index.html#research', async page => {
      assert.deepEqual(await legacyData(page),original);
      assert.equal(await page.evaluate(async ()=>(await MISStrategy.readResearchReports('BTC')).latest.provenance.runId),
        'legacy-report');
      const single = await research(page,'Single Test');
      await single.getByRole('button',{name:'Chạy một cấu hình'}).waitFor();
      await single.locator('#addIndicator').click();
      await single.locator('#ind_type').selectOption('MFI');
      await single.locator('#ind_weight').fill('5');
      await single.locator('#indSave').click();
      await single.locator('#indDialog').waitFor({state:'hidden'});
      await single.locator('#threshold').fill('61');
      await single.locator('#threshold').press('Tab');
      const draft=await page.evaluate(() => MISStrategy.read('BTC'));
      assert.equal(draft.flex.threshold,61);
      assert.ok(draft.flex.dynamic.some(row=>row.type==='MFI'&&row.weight===5));
      const auto = await research(page,'Auto Research');
      await auto.locator('#from').fill('2022-06-01');
      await auto.locator('#to').fill('2024-03-01');
      await auto.locator('#count').selectOption('100');
      await auto.locator('#mdd').fill('100');
      await auto.locator('#mae').fill('100');
      await auto.locator('summary').filter({hasText:'Nguồn cấu hình và dữ liệu'}).click();
      await auto.locator('#split').fill('2022-10-01');
      await auto.locator('[data-type][value="MFI"]').check();
      await auto.locator('#run').click();
      await auto.getByText('Hoàn tất · đã lưu trên thiết bị',{exact:true}).waitFor();
      const reportEvidence = await auto.locator('body').evaluate(async () => {
        const run = await autoStore();
        let duplicateRejected = false;
        try { await autoStore({...run, mode:run.mode==='A'?'B':'A'}); }
        catch (error) { duplicateRejected = error.name==='ConstraintError'; }
        const restored = await autoStore();
        return {run,duplicateRejected,unchanged:JSON.stringify(restored)===JSON.stringify(run)};
      });
      assert.ok(reportEvidence.run.results.length);
      assert.ok(reportEvidence.run.all.some(row=>row.flex.dynamic.some(ind=>ind.type==='MFI'&&ind.weight>0)
        && !['missing','error'].includes(row.status)));
      assert.equal(reportEvidence.duplicateRejected,true);
      assert.equal(reportEvidence.unchanged,true);
      const run = reportEvidence.run;
      const selectedId = await page.evaluate(async runId => {
        const {latest,byMode}=await MISStrategy.readResearchReports('BTC',runId);
        const row=MISStrategy.observationRows(latest)[0];
        if (byMode.A.provenance.runId!==runId || byMode.B) throw Error('Atomic pointers failed');
        MISStrategy.select('BTC',row.id);
        await pinnedResearchSnapshot('BTC',{snapshotId:'modern-snapshot',schema:2});
        return row.id;
      },run.provenance.runId);
      assert.equal(await page.evaluate(() => localStorage.getItem('mis-strategy-v181:BTC')),original.draft);
      assert.equal(await page.evaluate(() => localStorage.getItem('mis-v181-observation:BTC')),original.selection);
      return {draft,run,selectedId};
    });
    await activate(oldRoot,oldCache,newCache);
    const rolledBack = await pageAt('/index.html#research', async page => {
      assert.deepEqual(await legacyData(page),original);
      const errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      const single = await research(page,'Single Test');
      await single.getByRole('button',{name:'Chạy một cấu hình'}).waitFor();
      assert.match(await single.locator('#params').textContent(),/RSI14 ngày/);
      assert.doesNotMatch(await single.locator('#params').textContent(),/MFI/);
      assert.equal(await single.locator('#threshold').inputValue(),'62');
      await single.locator('#threshold').fill('64');
      await single.locator('#threshold').press('Tab');
      assert.deepEqual(errors,[]);
      assert.equal(await page.evaluate(async ()=>(await MISStrategy.readResearchReports('BTC')).latest.provenance.runId),
        'legacy-report');
      return legacyData(page);
    });
    assert.notEqual(rolledBack.draft,original.draft);
    assert.equal(JSON.parse(rolledBack.draft).flex.threshold,64);
    await activate(newRoot,newCache,oldCache);
    await pageAt('/index.html#research', async page => {
      const data = await page.evaluate(async id => {
        const {latest,selected}=await MISStrategy.readResearchReports('BTC',id);
        return {draft:MISStrategy.read('BTC'),latest,selected,selection:MISStrategy.selection('BTC'),
          legacy:localStorage.getItem('mis-strategy-v181:BTC'), snapshot:await pinnedResearchSnapshot('BTC')};
      },newer.run.provenance.runId);
      assert.deepEqual(data.draft,newer.draft);
      assert.deepEqual(data.latest,newer.run);
      assert.deepEqual(data.selected,newer.run);
      assert.equal(data.selection,newer.selectedId);
      assert.equal(data.legacy,rolledBack.draft);
      assert.equal(data.snapshot.snapshotId,'modern-snapshot');
      const malformed = await page.evaluate(async () => {
        const key = researchStorageKey('auto-asset:ETH');
        await withResearchReports('readwrite',store=>storageRequest(store.put(42,key)));
        let error;
        try { await MISStrategy.readResearchReports('ETH'); } catch(e) { error=e.message; }
        return { error, retained:await withResearchReports('readonly',store=>storageRequest(store.get(key))) };
      });
      assert.match(malformed.error,/Con trỏ/);
      assert.equal(malformed.retained,42);
    });
    await context.setOffline(true);
    await pageAt('/ces_monitor.html?coin=OKB', async page => {
      await page.waitForURL(origin+'/index.html?asset=OKB#overview');
      assert.match(await page.locator('.version').textContent(),/V1.9.0/);
    });
    Object.assign(result,{ upgrade:'PASS', rollbackSingleTest:'PASS', recoverMfiAndRealReport:'PASS',
      bothDraftsRetained:'PASS', legacyAndModernSnapshots:'PASS', duplicateAndMalformedPointer:'PASS',
      offlineBookmark:'PASS', researchRun:newer.run.provenance.runId, researchTrials:newer.run.done });
    console.log(JSON.stringify(result));
  } finally {
    await context.close();
    await new Promise(done=>server.close(done));
  }
}

(async () => {
  const binary = process.env.MIS_PACKAGED_CHROMIUM ? require('@sparticuz/chromium') : null;
  const browser = await chromium.launch(binary ? { executablePath:await binary.executablePath(),
    args:binary.args.filter(arg=>arg!=='--single-process') } : {});
  try {
    for (const viewport of [{width:1440,height:900},{width:414,height:896}]) await exercise(browser,viewport);
  } finally { await browser.close(); }
})().catch(error => { console.error(error);process.exitCode=1; });
