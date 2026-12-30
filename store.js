// Data layer. Uses Supabase when config.js is filled in, otherwise this browser's own storage.
const demo = !(CONFIG.SUPABASE_URL && CONFIG.SUPABASE_KEY);
const uuid = () => crypto.randomUUID ? crypto.randomUUID()
  : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
const toBlob = async url => (await fetch(url)).blob();
const ext = type => ({'image/jpeg':'jpg','image/webp':'webp','image/svg+xml':'svg'}[type] || 'png');

function localStore() {
  const open = new Promise((ok, no) => {
    const r = indexedDB.open('template-studio', 2);
    r.onupgradeneeded = () => { for (const n of ['templates','records','staff']) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, {keyPath:'id'}); };
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  const run = async (name, mode, fn) => {
    const db = await open;
    return new Promise((ok, no) => {
      const tx = db.transaction(name, mode), req = fn(tx.objectStore(name));
      tx.oncomplete = () => ok(req.result); tx.onerror = tx.onabort = () => no(tx.error);
    });
  };
  // Demo sign-in only. It shows how roles behave; it is not real security.
  const people = async () => {
    const all = await run('staff', 'readonly', s => s.getAll());
    if (all.length) return all;
    const first = {id:uuid(), email:'owner@demo.test', name:'Demo owner', role:'owner', password:'demo1234'};
    await run('staff', 'readwrite', s => s.put(first)); return [first];
  };
  const me = async () => (await people()).find(p => p.id === sessionStorage.getItem('demo-user')) || null;
  const guard = async (oldRole, newRole) => {
    const my = (await me())?.role, low = r => !r || r === 'editor' || r === 'viewer';
    if (my !== 'owner' && !(my === 'admin' && low(oldRole) && low(newRole))) throw new Error('You do not have permission to do that.');
  };
  const lastOwner = async p => p.role === 'owner' && (await people()).filter(x => x.role === 'owner').length < 2;
  return {
    token: async () => '',
    me,
    signIn: async (email, password) => {
      const p = (await people()).find(x => x.email === email.trim().toLowerCase() && x.password === password);
      if (!p) throw new Error('Wrong email or password.');
      sessionStorage.setItem('demo-user', p.id);
    },
    signOut: async () => sessionStorage.removeItem('demo-user'),
    changePassword: async password => { const p = await me(); await run('staff', 'readwrite', s => s.put({...p, password})); },
    listStaff: people,
    addStaff: async ({email, name, role, password}) => {
      await guard(null, role); email = email.trim().toLowerCase();
      if ((await people()).some(p => p.email === email)) throw new Error('That person is already on the team.');
      await run('staff', 'readwrite', s => s.put({id:uuid(), email, name, role, password}));
    },
    updateStaff: async (p, name, role) => {
      await guard(p.role, role);
      if (role !== 'owner' && await lastOwner(p)) throw new Error('There must always be at least one owner.');
      await run('staff', 'readwrite', s => s.put({...p, name, role}));
    },
    removeStaff: async p => {
      await guard(p.role, null);
      if (await lastOwner(p)) throw new Error('There must always be at least one owner.');
      await run('staff', 'readwrite', s => s.delete(p.id));
    },
    listTemplates: () => run('templates', 'readonly', s => s.getAll()),
    getTemplate: id => run('templates', 'readonly', s => s.get(id)),
    saveTemplate: t => run('templates', 'readwrite', s => s.put(t)),
    deleteTemplate: id => run('templates', 'readwrite', s => s.delete(id)),
    addRecord: r => run('records', 'readwrite', s => s.put({id:r.id, template_id:r.template.id, template_name:r.template.name,
      answers:r.answers, design_path:r.image, created_at:new Date().toISOString()})),
    listRecords: async () => (await run('records', 'readonly', s => s.getAll())).sort((a, b) => b.created_at.localeCompare(a.created_at)),
    deleteRecord: r => run('records', 'readwrite', s => s.delete(r.id)),
    fileUrl: async path => path
  };
}

function cloudStore() {
  const sb = supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY);
  const check = ({data, error}) => { if (error) throw error; return data; };
  const upload = async (bucket, path, url) => {
    const blob = await toBlob(url), full = `${path}.${ext(blob.type)}`;
    check(await sb.storage.from(bucket).upload(full, blob, {contentType: blob.type}));
    return full;
  };
  // Pictures inside a template are moved to file storage, and the design keeps their web address.
  const publish = async (id, src) => {
    if (!src || !src.startsWith('data:')) return src;
    const path = await upload('templates', `${id}/${uuid()}`, src);
    return sb.storage.from('templates').getPublicUrl(path).data.publicUrl;
  };
  const row = r => ({id:r.id, name:r.name, listed:r.listed, ...r.design});
  return {
    me: async () => {
      const {data} = await sb.auth.getSession();
      if (!data.session) return null;
      const p = check(await sb.from('staff').select('*').eq('user_id', data.session.user.id).maybeSingle());
      return p && {...p, id:p.user_id};
    },
    token: async () => (await sb.auth.getSession()).data.session?.access_token || '',
    signIn: async (email, password) => check(await sb.auth.signInWithPassword({email, password})),
    signOut: () => sb.auth.signOut(),
    changePassword: async password => check(await sb.auth.updateUser({password})),
    listStaff: async () => check(await sb.from('staff').select('*').order('created_at')).map(p => ({...p, id:p.user_id})),
    addStaff: async ({email, name, role, password}) => {
      // A separate client creates the account, so the person adding stays signed in.
      const other = supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY,
        {auth:{persistSession:false, autoRefreshToken:false, storageKey:'new-staff'}});
      const {error} = await other.auth.signUp({email, password});
      if (error && !/already/i.test(error.message)) throw error;
      if (error && !confirm(`${email} already has an account, and its password will not change. Only continue if you know this account belongs to them.`)) return;
      check(await sb.rpc('add_staff', {p_email:email, p_name:name, p_role:role}));
    },
    updateStaff: async (p, name, role) => check(await sb.rpc('update_staff', {p_user:p.id, p_name:name, p_role:role})),
    removeStaff: async p => check(await sb.rpc('remove_staff', {p_user:p.id})),
    listTemplates: async () => check(await sb.from('templates').select('*').order('updated_at', {ascending:false})).map(row),
    getTemplate: async id => { const r = check(await sb.rpc('get_template', {tid:id}))[0]; return r && row(r); },
    saveTemplate: async t => {
      const {id, name, listed, ...design} = structuredClone(t);
      design.bg = await publish(id, design.bg);
      for (const i of design.items) if (i.src) i.src = await publish(id, i.src);
      check(await sb.from('templates').upsert({id, name, listed:!!listed, design, updated_at:new Date().toISOString()}));
    },
    deleteTemplate: async id => check(await sb.from('templates').delete().eq('id', id)),
    addRecord: async r => {
      const base = `${r.template.id}/${r.id}`, answers = [];
      const design_path = await upload('records', `${base}/design-${uuid()}`, r.image);
      for (const a of r.answers)
        answers.push(a.type === 'image' && a.value ? {...a, value: await upload('records', `${base}/${uuid()}`, a.value)} : a);
      check(await sb.from('records').insert({id:r.id, template_id:r.template.id, template_name:r.template.name, answers, design_path}));
    },
    listRecords: async () => {
      const all = [];
      for (let from = 0; ; from += 1000) {
        const page = check(await sb.from('records').select('*').order('created_at', {ascending:false}).range(from, from + 999));
        all.push(...page); if (page.length < 1000) return all;
      }
    },
    deleteRecord: async r => {
      const paths = [r.design_path, ...r.answers.filter(a => a.type === 'image' && a.value).map(a => a.value)];
      check(await sb.storage.from('records').remove(paths));
      check(await sb.from('records').delete().eq('id', r.id));
    },
    fileUrl: async path => check(await sb.storage.from('records').createSignedUrl(path, 3600)).signedUrl
  };
}
const store = demo ? localStore() : cloudStore();
