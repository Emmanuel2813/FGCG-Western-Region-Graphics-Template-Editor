const app = document.getElementById('app'), nav = document.getElementById('nav');
let user = null, visit = 0;
const ROLES = {owner:'Owner', admin:'Admin', editor:'Editor', viewer:'Viewer'};
const ABOUT = {owner:'Everything, including managing owners and admins', admin:'Templates, records, and managing editors and viewers',
  editor:'Creates and edits templates', viewer:'Sees and exports records'};
const can = what => ({edit:['owner','admin','editor'], remove:['owner','admin'], records:['owner','admin','viewer'], team:['owner','admin']})[what].includes(user?.role);
const shareUrl = id => `${location.href.split('#')[0]}#/use/${id}`;
const copyLink = id => button('Copy link', async () => {
  try { await navigator.clipboard.writeText(shareUrl(id)); say('Link copied. Anyone with it can fill in this template only.'); }
  catch (e) { prompt('Copy this link:', shareUrl(id)); }
});
const say = t => document.getElementById('msg').textContent = t || '';
function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (k.startsWith('on') || k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v);
  e.append(...kids.filter(k => k != null && k !== false)); return e;
}
const button = (label, onclick, cls = '') => el('button', {type:'button', className:cls, onclick: async ev => {
  const b = ev.currentTarget; b.disabled = true;
  try { await onclick(); } catch (e) { console.error(e); say(e.message || 'Something went wrong. Please try again.'); }
  b.disabled = false;
}}, label);
const link = (label, href, cls = 'btn') => el('a', {href, className:cls}, label);
const filePick = (label, onfile) => el('label', {className:'file'}, label, el('input', {type:'file', accept:'image/*', onchange: async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { say(''); await onfile(f); } catch (err) { say(err.message); }
}}));
const field = (label, input) => el('label', {}, label, input);
const checkbox = (label, checked, onchange) => el('label', {className:'check'}, el('input', {type:'checkbox', checked, onchange: e => onchange(e.target.checked, e.target)}), label);
function download(url, name) { const a = el('a', {href:url, download:name}); document.body.append(a); a.click(); a.remove(); }
// Downloads are named person_template.
function fileName(answers, templateName, items = []) {
  const texts = answers.filter(a => a.type === 'text' && a.value);
  const person = texts.find(a => items.find(i => i.id === a.id)?.isName) || texts.find(a => a.isName)
    || texts.find(a => /\bname\b/i.test(a.question)) || texts[0];
  const clean = s => (s || '').replace(/[^\p{L}\p{M}\p{N} -]/gu, ' ').trim().replace(/\s+/g, ' ').slice(0, 60);
  return [clean(person?.value), clean(templateName)].filter(Boolean).join('_') || 'design';
}
function canvasFor(doc) { return el('canvas', {width:doc.w, height:doc.h}); }
function fitWidth(cv) { cv.style.width = Math.min(cv.width, Math.max(420, innerHeight - 150) * cv.width / cv.height) + 'px'; }

async function home() {
  const all = await store.listTemplates(), list = user ? all : all.filter(t => t.listed);
  return () => {
    const cards = list.map(t => {
      const cv = canvasFor(t); preload(t).then(() => render(cv.getContext('2d'), t), e => say(e.message));
      return el('article', {className:'card'}, el('div', {className:'thumb'}, cv), el('div', {className:'card-body'},
        el('h3', {}, t.name),
        user && el('span', {className:t.listed ? 'badge public' : 'badge'}, t.listed ? 'On home page' : 'Link only'),
        el('div', {className:'row'}, link('Use template', `#/use/${t.id}`, 'btn primary'), user && copyLink(t.id),
          can('edit') && link('Edit', `#/edit/${t.id}`),
          can('remove') && button('Delete', async () => { if (confirm(`Delete "${t.name}"? Its records are kept.`)) { await store.deleteTemplate(t.id); route(); } }, 'danger'))));
    });
    app.append(el('section', {className:'hero'},
        el('h1', {}, user ? `Welcome, ${user.name || user.email}` : 'Create your FGCG graphic in minutes'),
        el('p', {}, user ? `You are signed in as ${ROLES[user.role]}.` : 'Pick a design, add your name and photo, and download it ready to share.'),
        can('edit') && link('+ New template', '#/edit', 'btn light')),
      list.length ? el('div', {className:'cards'}, ...cards) : el('div', {className:'panel empty'},
        el('p', {}, user ? 'No templates yet.' : 'To fill in a design, open the link that was shared with you.')));
  };
}

function signIn() {
  if (user) return void app.append(el('div', {className:'panel login'}, el('p', {}, 'Your role does not allow this page.'), link('Back to templates', '#/')));
  const email = el('input', {type:'email', autocomplete:'username', required:true}), pass = el('input', {type:'password', autocomplete:'current-password', required:true});
  const go = button('Log in', () => {}, 'primary'); go.type = 'submit'; go.onclick = null;
  app.append(el('form', {className:'panel login', onsubmit:async e => {
    e.preventDefault(); go.disabled = true;
    try {
      await store.signIn(email.value, pass.value);
      if (!await store.me()) { await store.signOut(); throw new Error('This account has no access. Ask an owner or admin to add you.'); }
      if (location.hash === '#/admin') location.hash = '#/'; else route();
    } catch (err) { say(err.message); }
    go.disabled = false;
  }}, el('img', {src:'logo.png', alt:''}), el('h1', {}, 'Admin login'), field('Email', email), field('Password', pass), go,
    demo && el('p', {className:'muted'}, 'Demo login: owner@demo.test with password demo1234')));
}

/* ---------- Team and account ---------- */
async function team() {
  const list = can('team') ? await store.listStaff() : [];
  return () => {
    const mine = user.role === 'owner' ? Object.keys(ROLES) : ['editor','viewer'];
    const roleSelect = current => el('select', {'aria-label':'Role'}, ...mine.map(r => el('option', {value:r, selected:r === current}, ROLES[r])));
    const newPass = el('input', {type:'password', autocomplete:'new-password', minLength:8});
    app.append(el('h1', {}, can('team') ? 'Team' : 'My account'));
    if (can('team')) {
      const rows = list.map(p => {
        const editable = mine.includes(p.role), name = el('input', {value:p.name || '', 'aria-label':'Name'}), role = editable && roleSelect(p.role);
        return el('tr', {}, el('td', {}, editable ? name : p.name), el('td', {}, p.email + (p.id === user.id ? ' (you)' : '')),
          el('td', {}, editable ? role : ROLES[p.role]),
          el('td', {}, editable && el('div', {className:'row'},
            button('Save', async () => { await store.updateStaff(p, name.value.trim(), role.value); await route(); say('Saved.'); }),
            button('Remove', async () => { if (confirm(`Remove ${p.email} from the team?`)) { await store.removeStaff(p); await route(); say('Removed.'); } }, 'danger'))));
      });
      const name = el('input'), email = el('input', {type:'email', autocomplete:'off'}), pass = el('input', {type:'password', autocomplete:'new-password'}), role = roleSelect('editor');
      app.append(el('div', {className:'scroll'}, el('table', {}, el('tr', {}, ...['Name','Email','Role',''].map(t => el('th', {}, t))), ...rows)),
        el('div', {className:'two'},
          el('div', {className:'panel'}, el('h2', {}, 'Add a person'), field('Name', name), field('Email', email), field('Temporary password (8 or more characters)', pass), field('Role', role),
            button('Add to team', async () => {
              if (!email.value.includes('@') || pass.value.length < 8) throw new Error('Enter an email and a password of at least 8 characters.');
              await store.addStaff({email:email.value.trim(), name:name.value.trim(), role:role.value, password:pass.value}); await route(); say('Done. Give them the password privately and ask them to change it.');
            }, 'primary')),
          el('div', {className:'panel'}, el('h2', {}, 'What each role can do'), ...Object.keys(ROLES).map(r => el('p', {}, el('strong', {}, ROLES[r] + ': '), ABOUT[r])))));
    }
    app.append(el('div', {className:'panel narrow'}, el('h2', {}, 'Change my password'), field('New password', newPass),
      button('Change password', async () => {
        if (newPass.value.length < 8) throw new Error('Use at least 8 characters.');
        await store.changePassword(newPass.value); newPass.value = ''; say('Password changed.');
      })));
  };
}

/* ---------- Template builder ---------- */
const progressText = pct => say(pct < 100 ? `Getting the background remover ready: ${pct}%` : 'Removing the background…');
async function builder(id) {
  const found = id && await store.getTemplate(id);
  const doc = found ? structuredClone(found) : {id:uuid(), name:'', listed:false, w:1080, h:1350, bg:'', items:[]};
  await preload(doc);
  return () => {
    let sel = null, drag = null;
    const cv = canvasFor(doc), ctx = cv.getContext('2d'), format = el('div', {className:'panel'});
    cv.className = 'edit';
    const item = () => doc.items.find(i => i.id === sel);
    const unit = () => cv.width / (cv.getBoundingClientRect().width || cv.width);
    const handles = i => ({size:{x:i.w / 2, y:heightOf(i) / 2}, rot:{x:0, y:-heightOf(i) / 2 - 34 * unit()}});
    const draw = () => {
      render(ctx, doc); const i = item(); if (!i) return;
      const u = unit(), h = heightOf(i), k = handles(i);
      ctx.save(); ctx.translate(i.x, i.y); ctx.rotate(i.rot * Math.PI / 180);
      for (const [c, lw] of [['#fff', 4], ['#3e4095', 2]]) {
        ctx.strokeStyle = c; ctx.lineWidth = lw * u; ctx.strokeRect(-i.w / 2, -h / 2, i.w, h);
        ctx.beginPath(); ctx.moveTo(0, -h / 2); ctx.lineTo(0, k.rot.y); ctx.stroke();
      }
      ctx.fillStyle = '#fff'; ctx.lineWidth = 2 * u;
      ctx.beginPath(); ctx.rect(k.size.x - 8 * u, k.size.y - 8 * u, 16 * u, 16 * u); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, k.rot.y, 9 * u, 0, 7); ctx.fill(); ctx.stroke(); ctx.restore();
    };
    const select = i => { sel = i ? i.id : null; panel(); draw(); };
    const add = props => { const i = {id:uuid(), x:doc.w / 2, y:doc.h / 2, rot:0, opacity:1, color:'#28166f', ask:false, question:'', required:true, ...props}; doc.items.push(i); select(i); };
    const num = (label, i, key, min) => field(label, el('input', {type:'number', value:Math.round(i[key]), oninput:e => { const v = parseFloat(e.target.value); if (v >= min) { i[key] = v; draw(); } }}));
    const range = (label, i, key, min, max, step) => field(label, el('input', {type:'range', min, max, step, value:i[key] ?? 0, oninput:e => { i[key] = +e.target.value; draw(); }}));
    const colour = i => {
      const input = el('input', {type:'color', value:i.color, oninput:e => { i.color = e.target.value; draw(); }});
      return el('div', {}, field('Color', input), el('div', {className:'swatches'}, ...SWATCHES.map(c =>
        el('button', {type:'button', style:`background:${c}`, 'aria-label':`Color ${c}`, onclick:() => { i.color = input.value = c; draw(); }}))));
    };
    // Gradient for text and shapes; outline and shadow for text.
    function effects(i) {
      const toggle = (label, key) => checkbox(label, i[key], v => { i[key] = v; panel(); draw(); });
      const pick = (label, key, start) => field(label, el('input', {type:'color', value:i[key] || start, oninput:e => { i[key] = e.target.value; draw(); }}));
      const slide = (label, key, min, max, start) => field(label, el('input', {type:'range', min, max, step:1, value:i[key] ?? start, oninput:e => { i[key] = +e.target.value; draw(); }}));
      const parts = [toggle('Gradient (two colors)', 'gradient'),
        ...(i.gradient ? [pick('Second color', 'color2', '#ed3237'), slide('Gradient direction', 'angle', 0, 360, 90)] : [])];
      if (i.type === 'text') parts.push(
        toggle('Outline', 'outline'), ...(i.outline ? [pick('Outline color', 'outlineColor', '#ffffff'), slide('Outline thickness', 'outlineWidth', 1, 20, 6)] : []),
        toggle('Shadow', 'shadow'), ...(i.shadow ? [pick('Shadow color', 'shadowColor', '#000000'), slide('Shadow softness', 'shadowBlur', 0, 40, 12), slide('Shadow distance', 'shadowOffset', -20, 20, 6)] : []));
      return el('div', {className:'effects'}, el('h2', {}, 'Effects'), ...parts);
    }
    const setPicture = (i, pic) => { i.src = pic.src; };
    function panel() {
      const i = item(); format.replaceChildren(el('h2', {}, 'Selected item'));
      if (!i) { format.append(el('p', {className:'muted'}, 'Tap an item to format it or turn it into a question.')); return; }
      if (i.type === 'text' || i.type === 'image') {
        format.append(checkbox('Ask the person for this', i.ask, v => { i.ask = v; panel(); draw(); }));
        if (i.ask) format.append(
          field('Your question', el('input', {value:i.question, placeholder:i.type === 'text' ? 'What is your name?' : 'Upload your photo', oninput:e => i.question = e.target.value})),
          checkbox('Answer is required', i.required, v => i.required = v));
        if (i.ask && i.type === 'text') format.append(checkbox("This is the person's name (used in the file name)", i.isName, v => {
          doc.items.forEach(x => x.isName = false); i.isName = v;
        }));
      }
      if (i.type === 'text') {
        format.append(
          field(i.ask ? 'Sample answer' : 'Text', el('textarea', {value:i.text, oninput:e => { i.text = e.target.value; draw(); }})),
          field('Font', el('select', {onchange:async e => { i.font = e.target.value; await preload(doc); draw(); }}, ...Object.entries(FONT_GROUPS).map(([g, list]) => el('optgroup', {label:g}, ...list.map(f => el('option', {value:f, selected:f === i.font}, f)))))),
          el('div', {className:'row'}, num('Size', i, 'size', 6), num('Box width', i, 'w', 20)),
          el('div', {className:'row'},
            checkbox('Bold', i.bold, async v => { i.bold = v; await preload(doc); draw(); }),
            checkbox('Italic', i.italic, async v => { i.italic = v; await preload(doc); draw(); })),
          field('Align', el('select', {onchange:e => { i.align = e.target.value; draw(); }}, ...['left','center','right'].map(a => el('option', {value:a, selected:a === i.align}, a)))),
          range('Line spacing', i, 'leading', .8, 2, .05), colour(i), effects(i));
      } else {
        format.append(el('div', {className:'row'}, num('Width', i, 'w', 10), num('Height', i, 'h', 10)));
        if (i.type === 'image') {
          format.append(
            filePick(i.src ? 'Replace picture' : 'Choose picture', async f => { setPicture(i, await readPicture(f, 2000)); await preload(doc); panel(); draw(); }),
            i.src && button('Position picture', async () => { const c = await crop(i.src, i.w / i.h, shapeOf(i), i.radius); if (c) { setPicture(i, c); await preload(doc); draw(); } }),
            i.src && button('Remove background', async () => {
              say('Removing the background…');
              try { i.src = await removeBg(i.src, progressText); } catch (e) { console.error(e); throw new Error('Background removal failed. Check your connection and try again.'); }
              await preload(doc); panel(); draw(); say('Background removed.');
            }),
            field('Frame shape', el('select', {onchange:e => { i.shape = e.target.value; i.round = false; panel(); draw(); }},
              ...Object.entries(SHAPES).map(([v, t]) => el('option', {value:v, selected:v === shapeOf(i)}, t)))),
            i.ask && field('Background removal', el('select', {onchange:e => i.removal = e.target.value},
              ...[['optional','Optional: the person chooses'], ['always','Always remove it'], ['off','Do not offer it']].map(([v, t]) => el('option', {value:v, selected:v === (i.removal || 'optional')}, t)))),
            shapeOf(i) === 'rect' && range('Rounded corners', i, 'radius', 0, 50, 1));
        } else format.append(colour(i), effects(i), i.type === 'rect' && range('Rounded corners', i, 'radius', 0, 50, 1));
      }
      const move = step => { const a = doc.items, n = a.indexOf(i), m = n + step; if (m >= 0 && m < a.length) { [a[n], a[m]] = [a[m], a[n]]; draw(); } };
      format.append(range('Opacity', i, 'opacity', .05, 1, .05), num('Rotation (degrees)', i, 'rot', -360), el('div', {className:'row'},
        button('Forward', () => move(1)), button('Back', () => move(-1)),
        button('Duplicate', () => add({...i, id:uuid(), x:i.x + 30, y:i.y + 30})),
        button('Delete', () => { doc.items = doc.items.filter(x => x !== i); select(null); })));
    }

    const point = e => { const r = cv.getBoundingClientRect(); return {x:(e.clientX - r.left) * doc.w / r.width, y:(e.clientY - r.top) * doc.h / r.height}; };
    const local = (i, p) => { const a = -i.rot * Math.PI / 180, dx = p.x - i.x, dy = p.y - i.y; return {x:dx * Math.cos(a) - dy * Math.sin(a), y:dx * Math.sin(a) + dy * Math.cos(a)}; };
    const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < 20 * unit();
    cv.onpointerdown = e => {
      const p = point(e); let i = item(), mode = null;
      if (i) { const l = local(i, p), k = handles(i); if (near(l, k.rot)) mode = 'rot'; else if (near(l, k.size)) mode = 'size'; }
      if (!mode) { i = [...doc.items].reverse().find(t => { const l = local(t, p); return Math.abs(l.x) <= t.w / 2 && Math.abs(l.y) <= heightOf(t) / 2; }); mode = i && 'move'; select(i); }
      if (mode) { drag = {mode, p, start:{...i}, h:heightOf(i)}; cv.setPointerCapture(e.pointerId); }
    };
    cv.onpointermove = e => {
      if (!drag) return; const i = item(), p = point(e), s = drag.start;
      if (drag.mode === 'move') { i.x = s.x + p.x - drag.p.x; i.y = s.y + p.y - drag.p.y; }
      else if (drag.mode === 'rot') i.rot = Math.round(Math.atan2(p.y - i.y, p.x - i.x) * 180 / Math.PI + 90);
      else {
        const l = local(s, p);
        if (i.type === 'text' || i.type === 'image') {
          const f = Math.max(.08, (l.x * s.w / 2 + l.y * drag.h / 2) / ((s.w / 2) ** 2 + (drag.h / 2) ** 2));
          i.w = s.w * f; if (i.type === 'text') i.size = s.size * f; else i.h = s.h * f;
        } else { i.w = Math.max(20, l.x * 2); i.h = Math.max(20, l.y * 2); }
      }
      draw();
    };
    cv.onpointerup = cv.onpointercancel = () => { if (drag) { drag = null; panel(); } };

    const share = copyLink(doc.id); share.hidden = !found;
    const name = el('input', {value:doc.name, placeholder:'e.g. Birthday flyer', oninput:e => doc.name = e.target.value});
    const tools = el('div', {className:'panel'},
      field('Template name', name),
      checkbox('Show on the public home page', doc.listed, v => doc.listed = v),
      filePick('Upload background design', async f => {
        const p = await readPicture(f, 3000), sx = p.w / doc.w, sy = p.h / doc.h, s = Math.min(sx, sy);
        doc.items.forEach(i => { i.x *= sx; i.y *= sy; i.w *= s; if (i.h) i.h *= s; if (i.size) i.size *= s; });
        Object.assign(doc, {bg:p.src, w:p.w, h:p.h}); cv.width = p.w; cv.height = p.h; fitWidth(cv); await preload(doc); draw();
      }),
      el('h2', {}, 'Add'),
      button('Text', async () => { add({type:'text', text:'Your text', font:'Inter', size:Math.round(doc.w / 14), w:doc.w * .7, bold:true, italic:false, align:'center', leading:1.15}); await preload(doc); draw(); }),
      button('Picture frame', () => add({type:'image', src:'', w:doc.w * .35, h:doc.w * .35, radius:0})),
      el('div', {className:'row'},
        button('Box', () => add({type:'rect', w:doc.w * .4, h:doc.w * .18, color:'#ed3237', radius:0})),
        button('Circle', () => add({type:'oval', w:doc.w * .3, h:doc.w * .3, color:'#3e4095'}))),
      button('Save template', async () => {
        if (!doc.name.trim()) { name.focus(); throw new Error('Give the template a name first.'); }
        const missing = doc.items.find(i => i.ask && !i.question.trim());
        if (missing) { select(missing); throw new Error('Write a question for the selected item.'); }
        say('Saving…'); await store.saveTemplate(doc); share.hidden = false;
        say(doc.listed ? 'Template saved. It is on the home page.' : 'Template saved. Copy its link to share it.');
      }, 'primary'), share);
    app.append(el('div', {className:'work'}, tools, el('div', {className:'stage'}, cv), format));
    fitWidth(cv); panel(); draw();
  };
}

/* ---------- Filling in a template ---------- */
async function fill(id) {
  const doc = await store.getTemplate(id);
  if (!doc) return () => app.append(el('p', {}, 'That template no longer exists. '), link('See all templates', '#/'));
  await preload(doc);
  return () => {
    const values = {}, cv = canvasFor(doc), ctx = cv.getContext('2d');
    const draw = () => render(ctx, doc, {values});
    const asks = doc.items.filter(i => i.ask);
    let saved = null, busy = 0;
    const changed = () => { saved = null; draw(); };
    const form = el('div', {className:'panel questions'}, el('h1', {}, doc.name), el('p', {className:'muted'}, 'Fill in your details and watch your design update.'));
    for (const i of asks) {
      const label = i.question + (i.required ? '' : ' (optional)');
      if (i.type === 'text') {
        form.append(field(label, el('textarea', {maxLength:300, rows:2, oninput:e => { values[i.id] = e.target.value.trim(); changed(); }})));
        continue;
      }
      let original = null, cropped = null, cut = null, version = 0;
      const tools = el('div', {className:'row', hidden:true});
      const show = async (src) => { values[i.id] = src; await image(src); changed(); };
      const doCrop = async () => {
        const c = await crop(original, i.w / i.h, shapeOf(i), i.radius); if (!c) return false;
        version++; cropped = c.src; cut = null; toggle.querySelector('input').checked = false; await show(cropped);
        if (mode === 'always') await strip(); return true;
      };
      const mode = i.removal || 'optional';
      const strip = async () => {
        const mine = version; busy++; values[i.id] = null; changed(); say('Removing the background…');
        try {
          const result = await removeBg(cropped, progressText);
          if (mine === version) { await show(result); say('Background removed.'); }
        } catch (e) { console.error(e); say('Background removal failed. Check your connection, then press "Adjust picture" to try again.'); }
        busy--;
      };
      const toggle = checkbox('Remove background', false, async (on, box) => {
        if (!on) return show(cropped);
        const mine = version; busy++; box.disabled = true; say('Removing the background…');
        try {
          const result = cut || await removeBg(cropped, progressText);
          if (mine === version) { cut = result; if (box.checked) await show(cut); say('Background removed. Untick to bring it back.'); }
        } catch (e) { console.error(e); box.checked = false; say('Background removal failed. You can continue with the original picture.'); }
        busy--; box.disabled = false;
      });
      tools.append(button('Adjust picture', doCrop));
      if (mode === 'optional') tools.append(toggle);
      form.append(el('div', {}, el('div', {}, label), filePick('Choose picture', async f => {
        if (mode !== 'off') preloadBg();
        const p = await readPicture(f, 1600); original = p.src; version++;
        cropped = p.src; cut = null; toggle.querySelector('input').checked = false;
        tools.hidden = false; if (mode !== 'always') await show(p.src);
        // Closing the window keeps the whole picture, fitted to the frame.
        if (!await doCrop() && mode === 'always') await strip();
      })), tools);
    }
    if (!asks.length) form.append(el('p', {className:'muted'}, 'This template has nothing to fill in.'));
    form.append(el('p', {className:'muted'}, demo ? 'Demo mode: your entry is saved in this browser only.'
      : 'When you press the button, your answers, pictures and finished design are saved by the organiser.'),
      button('Save and download', async () => {
        if (busy) throw new Error('Please wait for the background removal to finish.');
        const missing = asks.find(i => i.required && !values[i.id]);
        if (missing) throw new Error(`Please answer: ${missing.question}`);
        await preload(doc);
        for (const v of asks) if (v.type === 'image' && values[v.id]) await image(values[v.id]);
        const out = canvasFor(doc), o = out.getContext('2d'); render(o, doc, {values, final:true});
        const png = out.toDataURL('image/png');
        if (!saved) {
          say('Saving…'); const rid = uuid();
          await store.addRecord({id:rid, template:doc, image:out.toDataURL('image/jpeg', .88),
            answers:asks.map(i => ({id:i.id, type:i.type, question:i.question, value:values[i.id] || '', isName:!!i.isName}))});
          saved = rid;
        }
        download(png, `${fileName(asks.map(i => ({id:i.id, type:i.type, question:i.question, value:values[i.id]})), doc.name, asks)}.png`); say('Saved. Your download has started.');
      }, 'primary'));
    app.append(el('div', {className:'work fill'}, form, el('div', {className:'stage'}, cv)));
    fitWidth(cv); draw();
  };
}

/* ---------- Records ---------- */
async function records() {
  const list = await store.listRecords();
  return () => {
    const csv = () => {
      // A leading = + - @ would run as a formula in Excel, so it is prefixed with an apostrophe.
      const q = v => `"${String(v).replace(/^([=+\-@\t\r])/, "'$1").replace(/"/g, '""')}"`;
      const rows = [['Date','Template','Record','Question','Answer'], ...list.flatMap(r => r.answers.map(a =>
        [r.created_at, r.template_name, r.id, a.question, a.type === 'image' ? (a.value ? '(picture)' : '') : a.value]))];
      const url = URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n')], {type:'text/csv'}));
      download(url, 'records.csv'); setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    const open = (label, path, name) => button(label, async () => {
      const blob = await toBlob(await store.fileUrl(path)), url = URL.createObjectURL(blob);
      download(url, `${name}.${ext(blob.type)}`); setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    const rows = list.map(r => el('tr', {},
      el('td', {}, new Date(r.created_at).toLocaleString()), el('td', {}, r.template_name),
      el('td', {}, ...r.answers.map(a => el('div', {}, el('strong', {}, a.question + ' '),
        a.type === 'image' ? (a.value ? open('Get picture', a.value, `picture-${r.id}`) : '(none)') : a.value))),
      el('td', {}, el('div', {className:'row'}, open('Get design', r.design_path, fileName(r.answers, r.template_name)),
        can('remove') && button('Delete', async () => { if (confirm('Delete this record permanently?')) { await store.deleteRecord(r); route(); } }, 'danger')))));
    app.append(el('h1', {}, `Records (${list.length})`), button('Export answers to Excel (CSV)', csv),
      el('div', {className:'scroll'}, el('table', {}, el('tr', {}, ...['Date','Template','Answers',''].map(t => el('th', {}, t))), ...rows)));
  };
}

async function route() {
  const mine = ++visit, [, page = '', id] = location.hash.split('/');
  say('');
  try {
    user = await store.me();
    let show;
    if (page === 'use') show = await fill(id);
    else if (page === 'admin') show = user ? await home() : signIn;
    else if (page === 'edit') show = can('edit') ? await builder(id) : signIn;
    else if (page === 'records') show = can('records') ? await records() : signIn;
    else if (page === 'team') show = user ? await team() : signIn;
    else show = await home();
    if (mine !== visit) return;
    // A visitor on a shared link sees only that template: no menu and no way to browse.
    const shared = page === 'use' && !user;
    document.querySelector('.brand').setAttribute('href', shared ? location.hash : '#/');
    nav.replaceChildren(...[!shared && link('Templates', '#/'), can('edit') && link('New template', '#/edit'), can('records') && link('Records', '#/records'),
      user && link(can('team') ? 'Team' : 'My account', '#/team'),
      user ? button('Log out', async () => { await store.signOut(); location.hash = '#/'; route(); }) : !shared && link('Admin login', '#/admin', 'btn primary')].filter(Boolean));
    document.getElementById('foot').textContent = 'Full Gospel Church of God, Western Region';
    app.replaceChildren(); show();
    if (demo) say('Demo mode: nothing is shared yet. See README.md to connect your database.');
  } catch (e) { console.error(e); say(`Could not load this page: ${e.message}`); }
}
addEventListener('hashchange', route);
route();
