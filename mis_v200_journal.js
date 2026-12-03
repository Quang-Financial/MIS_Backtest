'use strict';

const MISV200Journal = (() => {
  const key = (kind, id) => 'v200:' + kind + ':' + id;

  function scan(store, kind) {
    const prefix = key(kind, '');
    return storageRequest(store.getAll(IDBKeyRange.bound(prefix,prefix+'\uffff')));
  }

  function publish(coin) {
    window.dispatchEvent(new CustomEvent('mis-strategy-change', {
      detail:{asset:coin,source:'ranking'}
    }));
  }

  async function save(run, snapshot) {
    if (run.partial || !run.provenance?.runId || !snapshot?.snapshotId ||
        run.provenance.snapshotId !== snapshot.snapshotId) throw Error('Kết quả hoặc snapshot chưa hoàn tất.');
    const source = run.provenance.fearRetro;
    const archivedSource = snapshot.fearRetro;
    if (source?.policy !== archivedSource?.policy || source?.provider !== archivedSource?.provider ||
        source?.retrievedAt !== archivedSource?.retrievedAt) throw Error('Chính sách dữ liệu Fear & Greed không khớp snapshot.');
    const id = run.provenance.runId;
    const digest = await researchHash(run);
    await withResearchReports('readwrite', async store => {
      const name = key('run', run.coin+':'+id);
      const existing = await storageRequest(store.get(name));
      if (existing) {
        if (existing.digest !== digest) throw Error('Xung đột ID lượt chạy.');
        return;
      }
      const snapshotKey = key('snapshot',snapshot.snapshotId);
      if (await storageRequest(store.getKey(snapshotKey)) === undefined) {
        await storageRequest(store.add(snapshot,snapshotKey));
      }
      await storageRequest(store.add({run,digest,savedAt:Date.now()},name));
    });
    publish(run.coin);
  }

  async function read(coin) {
    return withResearchReports('readonly', async store => {
      const [runs, selection] = await Promise.all([
        scan(store,'run:'+coin),storageRequest(store.get(key('selected',coin))),
      ]);
      return {
        runs:runs.filter(entry=>entry.run.coin===coin).sort((a,b)=>
          b.savedAt-a.savedAt || a.run.provenance.runId.localeCompare(b.run.provenance.runId)),
        selection,
      };
    });
  }

  async function select(coin, id, runId) {
    await withResearchReports('readwrite', async store => {
      if (runId) {
        const record = await storageRequest(store.get(key('run',coin+':'+runId)));
        if (record?.run.coin !== coin) throw Error('Lượt chạy không còn trong nhật ký.');
        const run = record.run;
        const possible = MISStrategy.eligibleInSample(run);
        const valid = value => possible.some(row => MISStrategy.candidateId(run,row) === value);
        const memoryKey = key('selection',coin+':'+runId);
        if (!id) {
          const previous = await storageRequest(store.get(memoryKey));
          const active = await storageRequest(store.get(key('selected',coin)));
          const retained = previous ?? (active?.runId === runId ? active.id : undefined);
          const first = (run.v200 === 'single' ? possible : MISStrategy.ranking(run).rows)[0];
          id = valid(retained) ? retained : first && MISStrategy.candidateId(run,first);
        }
        if (!valid(id)) throw Error('Cấu hình không còn trong nhật ký hoặc không đủ điều kiện.');
        await storageRequest(store.put(id,memoryKey));
      }
      await storageRequest(store.put({id,runId},key('selected',coin)));
    });
    publish(coin);
  }

  async function remove(coin, runId) {
    await withResearchReports('readwrite', async store => {
      const name = key('run',coin+':'+runId);
      const record = await storageRequest(store.get(name));
      if (record?.run.coin !== coin) return;
      const selection = await storageRequest(store.get(key('selected',coin)));
      if (selection?.runId === runId) throw Error('Hãy chọn cấu hình khác trước khi xóa lượt đang dùng.');
      await storageRequest(store.delete(name));
      await storageRequest(store.delete(key('selection',coin+':'+runId)));
    });
    publish(coin);
  }

  async function snapshot(id) {
    return withResearchReports('readonly', store=>storageRequest(store.get(key('snapshot',id))));
  }

  return {save,read,select,remove,snapshot};
})();
