'use strict';
const $ = id => document.getElementById(id);
const state = { photos: [], current: null, agent: null };
const FALLBACK_IMG = 'https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?w=900&q=70&auto=format&fit=crop';
const AMENITY_WORDS = ['lift','security','power backup','parking','swimming pool','pool','gym','garden','modular kitchen','clubhouse','balcony','cctv','gas pipeline','vastu'];

function toast(msg){ const t=$('toast'); t.textContent=msg; t.classList.add('show'); clearTimeout(t._h); t._h=setTimeout(()=>t.classList.remove('show'),3400); }
function load(key,def){ try{ return JSON.parse(localStorage.getItem(key)) ?? def; }catch(e){ return def; } }
function save(key,val){ try{ localStorage.setItem(key,JSON.stringify(val)); }catch(e){} }
function esc(s){ return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

/* ---------- AI-style property extraction (rule engine, never invents) ---------- */
function extractProperty(text){
  const t = text.replace(/\r/g,'');
  const lower = t.toLowerCase();
  const lines = t.split('\n').map(s=>s.trim()).filter(Boolean);
  const grab = re => { const m = t.match(re); return m ? m[1].trim() : null; };

  const bhk = grab(/(\d+(?:\.\d+)?)\s*BHK/i);
  const listing = /for rent|rent\s*[:\-]|monthly rent|\/month|per month/.test(lower) ? 'Rent' : 'Sale';
  /* Price: labelled first, then ₹ amount, then a bare "85 lakh / 1.25 Cr".
     A deposit amount is never taken as the price/rent. */
  const withoutDeposit = t.replace(/deposit\s*[:\-]?\s*₹?\s*[\d.,]+\s*(?:crore|cr|lakh|lac|l)?/gi, '');
  let price = null, priceLabel = null;
  const unitMatch = withoutDeposit.match(/(?:price|rent|₹)?\s*[:\-]?\s*₹?\s*([\d.,]+)\s*(crore|cr|lakh|lac)\b/i);
  const plainMatch = withoutDeposit.match(/(?:price|rent)\s*[:\-]?\s*₹?\s*(\d[\d,]*)/i) || withoutDeposit.match(/₹\s*(\d[\d,]*)/);
  if(unitMatch){
    const num = parseFloat(unitMatch[1].replace(/,/g,''));
    const unit = unitMatch[2].toLowerCase();
    price = Math.round(num * (unit.startsWith('cr') ? 10000000 : 100000));
    priceLabel = '₹' + num + ' ' + (unit.startsWith('cr') ? 'Crore' : 'Lakh');
  } else if(plainMatch){
    price = parseInt(plainMatch[1].replace(/,/g,''),10) || null;
    priceLabel = price ? '₹' + price.toLocaleString('en-IN') : null;
  }
  if(price && listing === 'Rent') priceLabel += '/month';
  const depositRaw = grab(/deposit\s*[:\-]?\s*₹?\s*([\d.,]+)\s*(crore|cr|lakh|lac)?/i);
  const deposit = depositRaw ? Math.round(parseFloat(depositRaw.replace(/,/g,'')) * (/deposit[^0-9]*[\d.,]+\s*(lakh|lac)/i.test(t) ? 100000 : 1)) : null;
  const area = grab(/([\d,]+)\s*(?:sq\.?\s*ft|sqft|sft)/i);
  const floor = grab(/floor\s*[:\-]?\s*(\d+)/i) || grab(/(\d+)(?:st|nd|rd|th)\s*floor/i);
  const bathrooms = grab(/bath(?:room)?s?\s*[:\-]?\s*(\d+)/i);
  const location = grab(/location\s*[:\-]\s*(.+)/i)
    || grab(/\b(?:in|at)[ ]+([A-Z][A-Za-z]+(?:[ ][A-Z][A-Za-z]+)*(?:,[ ]*[A-Z][A-Za-z]+(?:[ ][A-Z][A-Za-z]+)*)?)/)
    || (grab(/([A-Za-z]+(?:[ ][A-Za-z]+)?[ ]+sector[ ]+\d+)/i) || '').replace(/^(flat|villa|apartment|home|shop|plot)[ ]+/i,'') || null;
  const city = location && location.includes(',') ? location.split(',').pop().trim() : null;
  let amenities = AMENITY_WORDS.filter(a => lower.includes(a))
    .map(a => a.replace(/\b\w/g, c => c.toUpperCase()).replace('Cctv','CCTV'));
  if(amenities.includes('Swimming Pool')) amenities = amenities.filter(a => a !== 'Pool');
  const type = /villa/.test(lower) ? 'Villa' : /plot/.test(lower) ? 'Plot' : /shop|office|commercial/.test(lower) ? 'Commercial' : 'Flat';
  const furnishing = /fully furnished/.test(lower) ? 'Fully Furnished' : /semi furnished/.test(lower) ? 'Semi Furnished' : /unfurnished/.test(lower) ? 'Unfurnished' : null;
  const titleLine = lines.find(l => /bhk|flat|villa|apartment|home|shop|plot/i.test(l) && !/price|area|location/i.test(l));
  let title = titleLine ? titleLine.replace(/[*_]/g,'').replace(/^(urgent sale|for sale|for rent|sale|rent)\s*[!:.\-]*/i,'').trim() : (bhk ? bhk + ' BHK ' + type : 'Property for ' + listing);
  if(title.length > 60) title = (bhk ? bhk + ' BHK ' + type : title.slice(0,57).trim() + '…') + (location ? ' — ' + location.replace(/\b\w/g, c => c.toUpperCase()) : '');
  const missing = [];
  if(!price) missing.push('price');
  if(!location) missing.push('location');
  if(!area) missing.push('area');
  if(!bhk && type==='Flat') missing.push('bedrooms');
  const confidence = Math.round(100 - missing.length*18 - (amenities.length?0:8));
  const descParts = [];
  descParts.push(title + (location ? ' in ' + location : '') + '.');
  if(area) descParts.push(area + ' sq ft of well-planned space' + (floor ? ' on the ' + floor + ' floor' : '') + '.');
  if(amenities.length) descParts.push('Amenities include ' + amenities.join(', ') + '.');
  descParts.push('Contact the agent on WhatsApp for a site visit.');
  return {
    title, description: descParts.join(' '), property_type: type, listing_type: listing,
    price, price_label: priceLabel, deposit, bedrooms: bhk ? Number(bhk) : null,
    bathrooms: bathrooms ? Number(bathrooms) : null,
    carpet_area: area ? Number(area.replace(/,/g,'')) : null,
    location: location || '', city: city || '', floor: floor ? Number(floor) : null,
    amenities, furnishing, parking: amenities.some(a=>/parking/i.test(a)),
    missing_fields: missing, confidence: Math.max(20, confidence)
  };
}
function slugify(p){
  const base = (p.title + ' ' + (p.location||'')).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,42);
  return base + '-' + Math.random().toString(36).slice(2,6);
}

/* ---------- property page rendering ---------- */
function propertyHTML(p, photos){
  const imgs = photos.length ? photos : [FALLBACK_IMG];
  const facts = [
    p.carpet_area && [p.carpet_area + ' sq ft','Carpet area'],
    p.bedrooms && [p.bedrooms + ' BHK','Bedrooms'],
    p.bathrooms && [p.bathrooms,'Bathrooms'],
    p.floor && [p.floor,'Floor'],
    p.furnishing && [p.furnishing,'Furnishing'],
    [p.listing_type,'For ' + p.listing_type]
  ].filter(Boolean);
  const phone = (state.agent && state.agent.phone) || '';
  const waText = encodeURIComponent('Hi, I am interested in "' + p.title + '" (' + (p.price_label||'') + '). Please share details.');
  return '<article class="prop-page">' +
    '<div class="cover"><img id="coverImg" src="' + imgs[0] + '" alt="' + esc(p.title) + '">' +
    '<span class="count">📷 ' + imgs.length + ' photo' + (imgs.length>1?'s':'') + '</span></div>' +
    '<div class="prop-body"><h3>' + esc(p.title) + '</h3>' +
    '<div class="prop-loc">📍 ' + esc(p.location || 'Location on request') + '</div>' +
    '<div class="prop-price">' + esc(p.price_label || 'Price on request') + '</div>' +
    '<p>' + esc(p.description) + '</p>' +
    '<div class="prop-facts">' + facts.map(f=>'<div><b>'+esc(f[0])+'</b><span>'+esc(f[1])+'</span></div>').join('') + '</div>' +
    (p.amenities.length ? '<strong>Amenities</strong><div class="amenities">' + p.amenities.map(a=>'<i>✓ '+esc(a)+'</i>').join('') + '</div>' : '') +
    (imgs.length>1 ? '<div class="gallery">' + imgs.map((src,i)=>'<img src="'+src+'" data-i="'+i+'" class="'+(i===0?'active':'')+'" alt="Property photo '+(i+1)+'">').join('') + '</div>' : '') +
    '<div class="prop-actions" style="margin-top:16px">' +
    '<a class="wa-btn" target="_blank" rel="noopener" href="https://wa.me/' + phone + '?text=' + waText + '">💬 Enquire on WhatsApp</a>' +
    '<a class="call-btn" href="' + (phone ? 'tel:+91'+phone : '#') + '">📞 Call Now</a></div>' +
    '<p class="muted" style="margin:12px 0 0;font-size:.85rem">Listed by ' + esc((state.agent && state.agent.biz) || 'FlatLink Agent') + ' · via FlatLink</p>' +
    '</div></article>';
}
function shareLink(p){
  const data = btoa(unescape(encodeURIComponent(JSON.stringify({p, photos: state.photos.slice(0,3)}))));
  return location.origin + location.pathname + '#/p/' + p.slug + '?d=' + data;
}

function generate(){
  const text = $('waInput').value.trim();
  if(text.length < 15){ toast('Pehle property details likho bhai'); return; }
  const p = extractProperty(text);
  p.slug = slugify(p);
  p.status = 'Published';
  p.views = 0;
  state.current = p;
  $('slugPill').textContent = '/p/' + p.slug;
  $('preview').innerHTML = propertyHTML(p, state.photos);
  bindGallery();
  const out = $('extractOut');
  out.hidden = false;
  out.textContent = 'AI extraction · confidence ' + p.confidence + '%\n' + JSON.stringify(p, null, 2);
  toast(p.missing_fields.length
    ? 'Page ban gaya ✅ Missing: ' + p.missing_fields.join(', ') + ' — agent se poochhna hoga'
    : 'Property page ready hai 🎉 Link copy karke share karo');
}
function bindGallery(){
  document.querySelectorAll('.gallery img').forEach(img=>{
    img.addEventListener('click',()=>{
      $('coverImg').src = img.src;
      document.querySelectorAll('.gallery img').forEach(x=>x.classList.toggle('active', x===img));
    });
  });
}

/* ---------- dashboard ---------- */
function renderDashboard(){
  const props = load('flatlink-properties', []);
  const leads = load('flatlink-leads', []);
  $('statProps').textContent = props.length;
  $('statPublished').textContent = props.filter(p=>p.status==='Published').length;
  $('statViews').textContent = props.reduce((s,p)=>s+(p.views||0),0);
  $('statLeads').textContent = leads.length;
  const list = $('propList');
  list.innerHTML = props.length ? '' : '<p class="muted">No properties yet — generate one above and save it.</p>';
  props.slice().reverse().forEach(p=>{
    const div=document.createElement('div'); div.className='prop-item';
    div.innerHTML = '<img src="'+((p.photos&&p.photos[0])||FALLBACK_IMG)+'" alt="">' +
      '<div class="meta"><strong>'+esc(p.title)+'</strong><span>📍 '+esc(p.location||'-')+' · '+esc(p.price_label||'')+' · 👁 '+(p.views||0)+'</span>' +
      '<span class="status">'+esc(p.status)+'</span></div>' +
      '<div class="row-actions"><a href="#/p/'+p.slug+'" data-view="'+p.slug+'">Preview</a>' +
      '<button data-share="'+p.slug+'" type="button">Share</button>' +
      '<button data-del="'+p.slug+'" type="button">Delete</button></div>';
    list.append(div);
  });
  const ll = $('leadList');
  ll.innerHTML = leads.length ? '' : '<p class="muted">Enquiries from your property pages will appear here.</p>';
  leads.slice().reverse().forEach(l=>{
    const div=document.createElement('div'); div.className='prop-item';
    div.innerHTML='<div class="meta"><strong>'+esc(l.name)+' · '+esc(l.phone)+'</strong><span>'+esc(l.property)+' · '+esc(l.date)+'</span><span class="status">'+esc(l.status)+'</span></div>';
    ll.append(div);
  });
}
document.addEventListener('click', e=>{
  const del=e.target.closest('[data-del]'), share=e.target.closest('[data-share]'), view=e.target.closest('[data-view]');
  let props=load('flatlink-properties',[]);
  if(del){ props=props.filter(p=>p.slug!==del.dataset.del); save('flatlink-properties',props); renderDashboard(); toast('Property delete ho gayi'); }
  if(share){
    const p=props.find(x=>x.slug===share.dataset.share);
    if(p){ state.photos=p.photos||[]; navigator.clipboard?.writeText(shareLink(p)); toast('Shareable link copy ho gaya 🔗'); }
  }
  if(view){
    const p=props.find(x=>x.slug===view.dataset.view);
    if(p){ p.views=(p.views||0)+1; save('flatlink-properties',props);
      state.current=p; state.photos=p.photos||[];
      $('preview').innerHTML=propertyHTML(p,state.photos); bindGallery();
      $('slugPill').textContent='/p/'+p.slug;
      document.getElementById('try').scrollIntoView({behavior:'smooth'});
      renderDashboard();
    }
  }
});

/* ---------- events ---------- */
$('generateBtn').addEventListener('click', generate);
$('photoInput').addEventListener('change', e=>{
  state.photos=[];
  [...e.target.files].slice(0,10).forEach(file=>{
    const reader=new FileReader();
    reader.onload=()=>{
      state.photos.push(reader.result);
      const img=document.createElement('img'); img.src=reader.result; img.alt='Property photo';
      $('thumbs').append(img);
    };
    reader.readAsDataURL(file);
  });
});
$('copyLinkBtn').addEventListener('click', async ()=>{
  if(!state.current){ toast('Pehle property page generate karo'); return; }
  try{ await navigator.clipboard.writeText(shareLink(state.current)); toast('Shareable link copy ho gaya 🔗 Customer ko bhej do'); }
  catch(e){ toast(shareLink(state.current)); }
});
$('saveBtn').addEventListener('click', ()=>{
  if(!state.current){ toast('Pehle property page generate karo'); return; }
  const props=load('flatlink-properties',[]);
  const toSave={...state.current, photos:state.photos.slice(0,4)};
  const idx=props.findIndex(p=>p.slug===toSave.slug);
  if(idx>=0) props[idx]=toSave; else props.push(toSave);
  save('flatlink-properties',props);
  renderDashboard();
  toast('Dashboard mein save ho gaya ✅');
  document.getElementById('dashboardSection').scrollIntoView({behavior:'smooth'});
});

/* auth (Phase 1 local profile; Supabase Auth in production) */
document.querySelectorAll('[data-open-auth]').forEach(b=>b.addEventListener('click',()=>{ $('authModal').hidden=false; }));
$('authClose').addEventListener('click',()=>{ $('authModal').hidden=true; });
$('authModal').addEventListener('click',e=>{ if(e.target.id==='authModal') $('authModal').hidden=true; });
$('authForm').addEventListener('submit',e=>{
  e.preventDefault();
  state.agent={ name:$('authName').value.trim(), biz:$('authBiz').value.trim(), phone:$('authPhone').value.replace(/\D/g,'').slice(-10) };
  save('flatlink-agent',state.agent);
  $('authModal').hidden=true;
  toast('Welcome '+(state.agent.name||'bhai')+' 👋 Dashboard ready hai');
  document.getElementById('dashboardSection').scrollIntoView({behavior:'smooth'});
});
document.querySelectorAll('[data-plan]').forEach(b=>b.addEventListener('click',()=>{
  toast(b.dataset.plan+' plan — Razorpay checkout backend connect hote hi live hoga. Abhi Free se shuru karo ✅');
  $('authModal').hidden=false;
}));

/* shared property link: #/p/slug?d=... */
(function openShared(){
  const m=location.hash.match(/#\/p\/([^?]+)\?d=(.+)/);
  if(!m) return;
  try{
    const data=JSON.parse(decodeURIComponent(escape(atob(m[2]))));
    state.current=data.p; state.photos=data.photos||[];
    $('preview').innerHTML=propertyHTML(data.p,state.photos); bindGallery();
    $('slugPill').textContent='/p/'+data.p.slug;
    document.title=data.p.title+' — FlatLink';
    setTimeout(()=>document.getElementById('try').scrollIntoView(),300);
    toast('Property page khul gaya 🏠');
  }catch(e){/* invalid link */}
})();

state.agent=load('flatlink-agent',null);
renderDashboard();
generate();
