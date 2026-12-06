import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createServer, preview } from 'vite'
import react from '@vitejs/plugin-react'

const chromePath = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('role access and regression through the public, administrative and student areas', {
  timeout: 240_000,
  skip: !existsSync(chromePath) && 'Set CHROME_PATH to run the isolated browser test.',
}, async (t) => {
  // No environment files, real credentials, database or external antibot provider.
  const productionFonts = process.env.QA_PRODUCTION_FONTS === '1'
  const server = productionFonts ? await preview({
    configFile: false, envDir: false, preview: { host: '127.0.0.1', port: 0 },
  }) : await createServer({
    configFile: false, envDir: false, cacheDir: mkdtempSync(join(process.cwd(), 'node_modules', '.vite-access-test-')), plugins: [react()],
    define: {
      'import.meta.env.VITE_TURNSTILE_SITE_KEY': JSON.stringify('isolated-test-key'),
      'import.meta.env.VITE_API_URL': JSON.stringify('http://127.0.0.1:1/api'),
    },
    server: { host: '127.0.0.1', port: 0 },
  })
  let chrome, socket
  t.after(async () => { socket?.close(); chrome?.kill(); await server.close() })
  if (!productionFonts) await server.listen()
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`
  const profile = mkdtempSync(join(tmpdir(), 'ltl-access-test-'))
  chrome = spawn(chromePath, ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { windowsHide: true, stdio: 'ignore' })
  const portFile = join(profile, 'DevToolsActivePort')
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await pause(50)
  const port = readFileSync(portFile, 'utf8').split('\n')[0]
  const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
  socket = new WebSocket(tabs.find((tab) => tab.type === 'page').webSocketDebuggerUrl.replace('localhost', '127.0.0.1'))
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }) })
  let id = 0
  const pending = new Map()
  const exceptions = []
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data)
    if (message.method === 'Runtime.exceptionThrown') exceptions.push(message.params.exceptionDetails.text)
    if (!message.id) return
    const callback = pending.get(message.id)
    pending.delete(message.id)
    message.error ? callback.reject(message.error) : callback.resolve(message.result)
  })
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const next = ++id
    pending.set(next, { resolve, reject })
    socket.send(JSON.stringify({ id: next, method, params }))
  })
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails))
    return result.result.value
  }
  const waitFor = async (expression) => {
    for (let i = 0; i < 100; i++) {
      if (await evaluate(`Boolean(${expression})`)) return
      await pause(50)
    }
    throw new Error(`Timed out: ${expression}`)
  }
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Network.enable')
  await send('Network.setBlockedURLs', { urls: ['https://*', 'http://localhost:*', 'http://127.0.0.1:1/*'] })
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.qaCalls = [];
    window.qaTimers = new Map();
    const nativeSetInterval = window.setInterval.bind(window);
    const nativeClearInterval = window.clearInterval.bind(window);
    window.setInterval = (callback, delay, ...args) => {
      const id = nativeSetInterval(callback, delay, ...args);
      if (delay === 30000 && sessionStorage.qaSchedule) qaTimers.set(id, () => callback(...args));
      return id;
    };
    window.clearInterval = id => { qaTimers.delete(id); nativeClearInterval(id); };
    window.turnstile = {render: (_element, options) => {setTimeout(()=>options.callback('test-token'),0);return 'test-widget'},remove:()=>{}};
    window.fetch = async (resource, options = {}) => {
      const url = String(resource);
      qaCalls.push({url,method:options.method || 'GET'});
      let body = {}, status = 200;
      const user = role => ({id:1,role,name:sessionStorage.qaStudentName || 'Conta de teste',email:'account@example.test',phone:'11999999999',...JSON.parse(sessionStorage.qaProfile||'{}')});
      if(url.endsWith('/auth/me')) {
        const role = sessionStorage.qaRole;
        if(role) body = {user:user(role)};
        else {status=401;body={error:{message:'Faça login'}};}
      } else if(url.endsWith('/auth/login')) {
        if(sessionStorage.qaLoginError) {status=401;body={error:{message:'Credenciais inválidas'}};}
        else {sessionStorage.qaRole=sessionStorage.qaLoginRole;body={user:user(sessionStorage.qaRole)};}
      } else if(url.endsWith('/auth/register')) {
        sessionStorage.qaRole='STUDENT';
        status=201;body={user:user('STUDENT')};
      } else if (url.endsWith('/auth/forgot-password')) {
        body={message:'Se houver uma conta associada, você receberá as instruções.'};
      } else if(url.endsWith('/auth/logout')) sessionStorage.removeItem('qaRole');
      else if(url.endsWith('/account/profile') && options.method === 'PATCH') {
        sessionStorage.qaProfile=options.body;
        body={user:user(sessionStorage.qaRole)};
      }
      else if(url.endsWith('/account/password')) body={message:'Senha alterada no ambiente simulado.'};
      else if(url.includes('/admin/google-calendar')) {
        const calendarState = () => JSON.parse(sessionStorage.qaCalendarState || '{"configured":false,"status":"DISCONNECTED","pending":0}');
        if(url.endsWith('/status')) body=calendarState();
        else if(url.endsWith('/calendars')) body={calendars:[{id:'teacher@example.test',summary:'Professor',primary:true},{id:'secondary@example.test',summary:'Aulas'}]};
        else if(url.endsWith('/calendar')) {body={...calendarState(),calendarId:JSON.parse(options.body).calendarId};sessionStorage.qaCalendarState=JSON.stringify(body);}
        else if(url.endsWith('/disconnect')) {sessionStorage.qaCalendarState=JSON.stringify({configured:true,status:'DISCONNECTED',pending:0});body={revocationFailed:false};}
        else if(url.endsWith('/sync')) {body={...calendarState(),status:'CONNECTED',pending:0};sessionStorage.qaCalendarState=JSON.stringify(body);}
      }
      else if(url.endsWith('/admin/schedule')) {
        const slots=JSON.parse(sessionStorage.qaSchedule || '[]');
        if(options.method==='POST'){
          if(sessionStorage.qaAdminCreateError) return new Response(JSON.stringify({error:{code:'CONFLICT',message:'O horário foi ocupado durante a confirmação.'}}),{status:409,headers:{'Content-Type':'application/json'}});
          const payload=JSON.parse(options.body);
          const slot={...payload,id:90,calendarConflict:false};
          sessionStorage.qaAdminCreatedPayload=options.body;
          sessionStorage.qaSchedule=JSON.stringify([...slots,slot]);
          body={slot}; status=201;
        }else body={slots};
      }
      else if(url.includes('/admin/schedule/') && options.method==='PATCH'){
        const id=Number(url.split('/').at(-1)), patch=JSON.parse(options.body);
        const slots=JSON.parse(sessionStorage.qaSchedule || '[]').map(slot=>slot.id===id?{...slot,...patch}:slot);
        sessionStorage.qaSchedule=JSON.stringify(slots);
        body={slot:slots.find(slot=>slot.id===id)};
      }
      else if(url.includes('/schedule')) {
        if(sessionStorage.qaScheduleError) {status=503;body={error:{code:'CALENDAR_AVAILABILITY_UNVERIFIED',message:'Agenda indisponível'}};}
        else body={slots:JSON.parse(sessionStorage.qaAvailableSlots || '[]')};
      }
      else if(url.includes('/admin/billing')) {
        const settings=()=>JSON.parse(sessionStorage.qaBillingSettings||'{"enabled":false,"pixKey":null,"followupIntervalDays":null,"providerConfigured":false}');
        const invoices=()=>JSON.parse(sessionStorage.qaInvoices||'[]');
        if(url.endsWith('/settings')) {if(options.method==='PATCH')sessionStorage.qaBillingSettings=JSON.stringify({...settings(),...JSON.parse(options.body)});body={settings:settings()};}
        else if(url.endsWith('/students')) body={students:[{id:1,name:'Aluno financeiro',email:'student@example.test',plan:{id:2,name:'Trimestral',kind:'TERM',priceCents:35000}}]};
        else if(url.endsWith('/pay')) {sessionStorage.qaInvoices=JSON.stringify(invoices().map(invoice=>({...invoice,status:'PAID',paidAt:new Date().toISOString()})));sessionStorage.qaBillingBlocked='';}
        else if(url.endsWith('/process')) {sessionStorage.qaInvoices=JSON.stringify(invoices().map(invoice=>({...invoice,status:'DELINQUENT',events:[1,2,3].map(attempt=>({id:String(attempt),kind:'FOLLOWUP',attempt,date:'2027-01-10',channel:'EMAIL',status:'FAILED',failureCode:'HTTP_503'}))})));sessionStorage.qaBillingBlocked='true';}
        else if(options.method==='POST') {const input=JSON.parse(options.body),invoice={id:1,userId:input.userId,studentName:'Aluno financeiro',studentEmail:'student@example.test',planName:'Trimestral',dueDate:input.dueDate,amountCents:input.amountCents,status:'OPEN',events:[],paidAt:null};sessionStorage.qaInvoices=JSON.stringify([...invoices(),invoice]);body={invoiceId:1};}
        else body={invoices:invoices(),nextCursor:null};
      }
      else if(url.includes('/billing/me')) {
        const beforeId=new URL(url).searchParams.get('beforeId');
        const older=JSON.parse(sessionStorage.qaOlderInvoices||'[]');
        const invoices=(beforeId?older:JSON.parse(sessionStorage.qaInvoices||'[]')).map(({studentName,studentEmail,...invoice})=>invoice);
        body={invoices,blocked:sessionStorage.qaBillingBlocked==='true',pixKey:invoices.some(invoice=>!invoice.paidAt)?JSON.parse(sessionStorage.qaBillingSettings||'{}').pixKey:null,nextCursor:(!beforeId&&older.length)?invoices.at(-1).id:null};
      }
      else if(url.includes('/plans')&&!url.includes('/leads')) {
        let plans=JSON.parse(sessionStorage.qaPlans||'null')||[{id:1,name:'Aula avulsa',kind:'SINGLE',periodMonths:null,lessonsPerWeek:null,hoursPerWeek:null,maxLessonMinutes:60,priceCents:null,active:true},{id:2,name:'Trimestral',kind:'TERM',periodMonths:3,lessonsPerWeek:null,hoursPerWeek:null,maxLessonMinutes:60,priceCents:null,active:true}];
        if(options.method==='POST'){const plan={...JSON.parse(options.body),id:plans.length+1};plans.push(plan);body={plan};sessionStorage.qaPlans=JSON.stringify(plans);}
        else if(options.method==='PATCH'){const plan={...JSON.parse(options.body),id:Number(url.split('/').at(-1))};plans=plans.map(item=>item.id===plan.id?plan:item);body={plan};sessionStorage.qaPlans=JSON.stringify(plans);}
        else body={plans:url.includes('/admin/')?plans:plans.filter(plan=>plan.active)};
      }
      else if(url.includes('/account/plan')) body={assignment:sessionStorage.qaAssignment?JSON.parse(sessionStorage.qaAssignment):null};
      else if(url.includes('/students/converted')) body={students:[]};
      else if(url.includes('/leads/stages')) body={stages:[['NEW','Novo lead'],['INTERESTED','Contato realizado'],['SCHEDULED','Aula experimental agendada'],['TRIAL_COMPLETED','Aula experimental realizada'],['PROPOSAL_PRESENTED','Plano apresentado'],['CONVERTED','Matriculado'],['DELINQUENT','Inadimplente/Abandono'],['LOST','Perdido']].map(([code,name],index)=>({code,name,position:index+1,description:'Descrição do catálogo',allowedTransitions:[],allowedCorrections:[]}))};
      else if(url.includes('/leads/automations')) {
        const automations=JSON.parse(sessionStorage.qaAutomations||'null')||['NEW','INTERESTED','SCHEDULED','TRIAL_COMPLETED','PROPOSAL_PRESENTED','CONVERTED','DELINQUENT','LOST'].map(stage=>({stage,enabled:false,channel:'EMAIL',subject:'',body:''}));
        if(options.method==='PATCH') {Object.assign(automations.find(item=>item.stage===url.split('/').at(-1)),JSON.parse(options.body));sessionStorage.qaAutomations=JSON.stringify(automations);}
        body={providerConfigured:false,automations};
      }
      else if(url.includes('/leads/metrics')) body={metrics:{},funnel:{}};
      else if(url.includes('/leads/')&&url.includes('/history')) body={history:JSON.parse(sessionStorage.qaLeadHistory||'[]'),nextCursor:null};
      else if(url.includes('/leads/')&&url.endsWith('/consent')) {const lead=JSON.parse(sessionStorage.qaLead);sessionStorage.qaLead=JSON.stringify({...lead,messageConsent:JSON.parse(options.body).consent});}
      else if(url.includes('/leads/')&&url.endsWith('/plan')) {
        const lead=JSON.parse(sessionStorage.qaLead),input=JSON.parse(options.body),planId=input.planId,planName=planId===2?'Trimestral':null;
        const assignedPlan=input.assignToStudent?{id:planId,name:planName,kind:'TERM',periodMonths:3,lessonsPerWeek:null,hoursPerWeek:null,maxLessonMinutes:60,priceCents:null}:lead.assignedPlan;
        sessionStorage.qaLead=JSON.stringify({...lead,selectedPlanId:planId,planName,assignedPlan});
        if(input.assignToStudent)sessionStorage.qaAssignment=JSON.stringify({plan:assignedPlan,assignedAt:new Date().toISOString()});
      }
      else if(url.includes('/leads/')&&options.method==='PATCH') {
        const lead=JSON.parse(sessionStorage.qaLead),next=JSON.parse(options.body).status;
        sessionStorage.qaLeadHistory=JSON.stringify([{id:'1',previousStatus:lead.status,newStatus:next,origin:'MANUAL',changedAt:new Date().toISOString()}]);
        body={lead:{...lead,status:next,allowedTransitions:next==='INTERESTED'?['SCHEDULED']:[]}};sessionStorage.qaLead=JSON.stringify(body.lead);
      }
      else if(url.endsWith('/leads')&&options.method==='POST') {sessionStorage.qaPublicLead=options.body;body={lead:{created:true}};}
      else if(url.includes('/leads')) {const lead=sessionStorage.qaLead?JSON.parse(sessionStorage.qaLead):null,filter=new URL(url).searchParams.get('status');body={leads:lead&&(!filter||filter===lead.status)?[lead]:[],nextCursor:null};}
      else if(url.includes('/bookings/eligibility')) body=sessionStorage.qaBillingBlocked?{canBook:false,nextLessonType:null,message:'Novas reservas estão bloqueadas por uma pendência financeira.'}:{canBook:true,nextLessonType:'TRIAL'};
      else if(url.includes('/bookings')) {
        let lessons = JSON.parse(sessionStorage.qaLessons || '[]');
        if (['PATCH','POST'].includes(options.method) && sessionStorage.qaExpiredBooking) {
          delete sessionStorage.qaRole;
          status=401;body={error:{code:'UNAUTHORIZED',message:'Sessão expirada'}};
        } else if (['PATCH','POST'].includes(options.method) && sessionStorage.qaBookingConflict) {
          const slotId = JSON.parse(options.body).slotId ?? JSON.parse(options.body).newSlotId;
          sessionStorage.qaAvailableSlots = JSON.stringify(JSON.parse(sessionStorage.qaAvailableSlots || '[]').filter(slot=>slot.id!==slotId));
          status=409;body={error:{code:'SLOT_UNAVAILABLE',message:'Horário indisponível'}};
        } else if (options.method === 'PATCH') {
          const id = Number(url.split('/').at(-2));
          const available = JSON.parse(sessionStorage.qaAvailableSlots);
          const slot = available.find(item => item.id === JSON.parse(options.body).newSlotId);
          const source = lessons.find(lesson => lesson.bookingId === id);
          if(source?.slotId === 30) {
            sessionStorage.qaAvailableSlots=JSON.stringify([...available.filter(item=>item.id!==slot.id),
              {id:source.slotId, startsAt:source.startsAt, durationMinutes:source.durationMinutes}]);
          }
          lessons = lessons.map(lesson => lesson.bookingId === id ? {...lesson, startsAt:slot.startsAt, slotId:slot.id} : lesson);
          sessionStorage.qaLessons = JSON.stringify(lessons);
          body = {booking:{bookingId:id,slotId:slot.id}};
        } else if (options.method === 'DELETE') {
          const id = Number(url.split('/').at(-1));
          const cancelled=lessons.find(lesson=>lesson.bookingId===id);
          const available=JSON.parse(sessionStorage.qaAvailableSlots || '[]');
          if(cancelled?.slotId) {
            sessionStorage.qaReleased=JSON.stringify({id:cancelled.slotId,startsAt:cancelled.startsAt,durationMinutes:cancelled.durationMinutes});
            if(!available.some(slot=>slot.id===cancelled.slotId)) available.push(JSON.parse(sessionStorage.qaReleased));
            sessionStorage.qaAvailableSlots=JSON.stringify(available);
          }
          sessionStorage.qaLessons = JSON.stringify(lessons.map(lesson=>lesson.bookingId===id ? {...lesson,status:'CANCELLED',
            cancellation:{reason:null,cancelledAt:new Date().toISOString(),actorRole:'STUDENT'}} : lesson));
          return new Response(null, {status:204});
        } else if (options.method === 'POST') {
          const slot = JSON.parse(sessionStorage.qaAvailableSlots).find(item => item.id === JSON.parse(options.body).slotId);
          const booking = {bookingId:14,slotId:slot.id,startsAt:slot.startsAt,durationMinutes:slot.durationMinutes,type:'TRIAL',status:'BOOKED'};
          sessionStorage.qaLessons = JSON.stringify([...lessons, booking]);
          body = {booking}; status = 201;
        } else if (sessionStorage.qaLessonsError) {
          status=503; body={error:{message:'Agenda temporariamente indisponível.'}};
        } else body={lessons};
      }
      return new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
    };
  ` })
  await send('Page.navigate', { url: `${origin}/login` })
  await waitFor(`document.querySelector('#login-title')`)
  await send('DOM.enable')
  await send('CSS.enable')
  async function assertRenderedFont(selector, expected, weight) {
    const { font, computedWeight } = await evaluate(`document.fonts.ready.then(() => {
      const style = getComputedStyle(document.querySelector(${JSON.stringify(selector)}));
      return {font:style.fontFamily,computedWeight:style.fontWeight};
    })`)
    assert.ok(font.includes(expected), `${selector} family ${font}`)
    assert.equal(computedWeight, String(weight), `${selector} weight`)
    const { root } = await send('DOM.getDocument')
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector })
    const { fonts } = await send('CSS.getPlatformFontsForNode', { nodeId })
    assert.ok(fonts.some(face => face.isCustomFont && face.familyName.includes(expected) && face.glyphCount > 0),
      `${selector} expected rendered ${expected}, found ${JSON.stringify(fonts)}`)
  }
  await assertRenderedFont('h1', 'Playfair Display', 700)
  await assertRenderedFont('#login-title', 'Playfair Display', 700)
  await assertRenderedFont('.auth-intro > p:last-child', 'Inter', 400)
  await assertRenderedFont('.auth-form button[type=submit]', 'Inter', 600)
  assert.deepEqual(await evaluate(`Promise.all(['700 32px "Playfair Display"','600 22px "Playfair Display"','italic 700 22px "Playfair Display"','500 16px Inter','600 16px Inter','italic 600 16px Inter'].map(font =>
    document.fonts.load(font, 'Ação e inglês').then(faces => faces.some(face => face.status === 'loaded' && face.weight === '400 900'))))`), [true,true,true,true,true,true])
  if (productionFonts) {
    const fontResources = await evaluate(`[...new Set(performance.getEntriesByType('resource').map(entry => entry.name).filter(name => name.endsWith('.woff2')))].map(name => new URL(name).origin)`)
    assert.equal(fontResources.length, 4)
    assert.ok(fontResources.every(fontOrigin => fontOrigin === origin))
    console.log('Production: Playfair Display and Inter rendered from four local WOFF2 files with external HTTPS blocked.')
    return
  }
  const visit = async (path, role = '') => {
    await evaluate(`sessionStorage.setItem('qaRole', ${JSON.stringify(role)})`)
    await send('Page.navigate', { url: `${origin}${path}` })
    await waitFor(`window.qaCalls?.some(call => call.url.endsWith('/auth/me')) && !document.body.textContent.includes('Verificando acesso...')`)
  }
  const noAdminRequests = async () => assert.equal(await evaluate(`qaCalls.some(call => call.url.includes('/api/admin/'))`), false)
  for (const path of ['/admin/agenda', '/admin/leads', '/admin/planos', '/admin/financeiro']) {
    await visit(path)
    await waitFor(`location.pathname === '/admin/login' && document.querySelector('#login-title')`)
    await noAdminRequests()
    assert.equal(await evaluate(`document.querySelector('.site-header') === null && document.querySelector('a[href="/cadastro"]') === null`), true)
    await visit(path, 'STUDENT')
    await waitFor(`location.pathname === '/minhas-aulas'`)
    await noAdminRequests()
    await visit(path, 'ADMIN')
    await waitFor(`document.querySelector('.admin-header')`)
    assert.equal(await evaluate('location.pathname'), path)
    assert.equal(await evaluate(`qaCalls.some(call => call.url.includes('/api/admin/'))`), true)
  }
  for (const role of ['STUDENT', 'ADMIN']) {
    for (const path of ['/login', '/admin/login']) {
      await visit(path, role)
      await waitFor(`location.pathname === '${role === 'ADMIN' ? '/admin/agenda' : '/minha-conta'}'`)
    }
  }
  // Exercise actual form submission and the existing AuthProvider/signIn path.
  const submitLogin = async (role) => {
    await waitFor(`document.querySelector('.auth-form button[type=submit]')?.disabled === false`)
    await evaluate(`sessionStorage.qaLoginRole = '${role}';
      for (const [selector,value] of [['#login-email','account@example.test'],['#login-password','test-password']]) {
        const input = document.querySelector(selector);
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);
        input.dispatchEvent(new Event('input',{bubbles:true}));
      }`)
    await evaluate(`document.querySelector('.auth-form').requestSubmit()`)
  }
  for (const role of ['STUDENT', 'ADMIN']) {
    for (const path of ['/login', '/admin/login']) {
      await visit(path)
      await submitLogin(role)
      await waitFor(`location.pathname === '${role === 'ADMIN' ? '/admin/agenda' : '/minha-conta'}'`)
      assert.equal(await evaluate(`qaCalls.filter(call=>call.url.endsWith('/auth/login')).length`), 1)
    }
  }
  await visit('/admin/login')
  await evaluate(`sessionStorage.qaLoginError = 'true'`)
  await submitLogin('ADMIN')
  await waitFor(`document.querySelector('[role=alert]')?.textContent.includes('Credenciais inválidas')`)
  assert.equal(await evaluate('location.pathname'), '/admin/login')
  await noAdminRequests()
  await evaluate(`sessionStorage.removeItem('qaLoginError')`)
  await visit('/login?redirect=/admin/agenda', 'STUDENT')
  await waitFor(`location.pathname === '/minha-conta'`)
  await noAdminRequests()
  await visit('/login?redirect=/agendar&slotId=42', 'STUDENT')
  await waitFor(`location.pathname === '/agendar'`)
  assert.equal(await evaluate('location.search'), '?slotId=42')
  for (const role of ['', 'STUDENT', 'ADMIN']) {
    await visit('/login', role)
    if (role) await waitFor(`location.pathname !== '/login'`)
    await send('Page.navigate', { url: `${origin}/` })
    await waitFor(`document.querySelector('.site-header')`)
    await evaluate(`document.querySelector('.mobile-menu-button').click()`)
    await waitFor(`document.querySelector('#mobile-navigation')`)
    assert.equal(await evaluate(`Array.from(document.querySelectorAll('.site-header a,.site-footer a')).some(link=>link.getAttribute('href')?.startsWith('/admin'))`), false)
    if (role === 'STUDENT') {
      assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('.desktop-actions a[href="/minha-conta"], #mobile-navigation a[href="/minha-conta"]'), link => link.textContent)`), ['Área do aluno', 'Área do aluno'])
      assert.equal(await evaluate(`Boolean(document.querySelector('.site-header a[href="/minhas-aulas"]'))`), false)
    }
  }
  await visit('/admin/agenda', 'ADMIN')
  await waitFor(`document.querySelector('.admin-header__account button')`)
  await evaluate(`document.querySelector('.admin-header__account button').click()`)
  await waitFor(`location.pathname === '/admin/login' && document.querySelector('#login-title')`)
  assert.equal(await evaluate(`document.querySelector('.admin-schedule') === null`), true)

  // Calendar UI uses only safe status data; OAuth credentials never enter this fixture/frontend.
  await visit('/admin/agenda', 'ADMIN')
  await waitFor(`document.querySelector('.calendar-integration')?.textContent.includes('Configuração do Google Cloud pendente')`)
  assert.equal(await evaluate(`Array.from(document.querySelectorAll('.calendar-integration button')).some(button=>button.textContent==='Conectar Google Calendar')`), false)
  await evaluate(`sessionStorage.qaCalendarState=JSON.stringify({configured:true,status:'CONNECTED',accountEmail:'teacher@example.test',calendarId:'teacher@example.test',pending:2})`)
  await visit('/admin/agenda','ADMIN')
  await waitFor(`document.querySelector('#google-calendar-selection')?.options.length===2`)
  await evaluate(`document.querySelector('.admin-integration summary').click()`)
  await evaluate(`const selection=document.querySelector('#google-calendar-selection');selection.value='secondary@example.test';selection.dispatchEvent(new Event('change',{bubbles:true}))`)
  await evaluate(`document.querySelector('.calendar-integration form').requestSubmit()`)
  await waitFor(`document.querySelector('.calendar-integration')?.textContent.includes('Calendário atualizado.')`)
  assert.equal(await evaluate(`JSON.parse(sessionStorage.qaCalendarState).calendarId`),'secondary@example.test')
  for (const width of [320,390,768,1440]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false})
    assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true,`Calendar UI overflow at ${width}`)
  }
  await evaluate(`sessionStorage.qaCalendarState=JSON.stringify({...JSON.parse(sessionStorage.qaCalendarState),status:'ERROR',pending:1})`)
  await visit('/admin/agenda','ADMIN')
  await waitFor(`document.querySelector('.calendar-integration__status')?.textContent==='Erro'`)
  await waitFor(`document.querySelector('.availability-summary')?.textContent.includes('A sincronização não está confirmada')`)
  await evaluate(`document.querySelector('.admin-integration summary').click()`)
  await evaluate(`Array.from(document.querySelectorAll('.calendar-integration button')).find(button=>button.textContent==='Sincronizar pendentes').click()`)
  await waitFor(`document.querySelector('.calendar-integration__status')?.textContent==='Conectado'`)
  await waitFor(`document.querySelector('.availability-summary')?.textContent.includes('processada pela fila')`)
  await evaluate(`Array.from(document.querySelectorAll('.calendar-integration button')).find(button=>button.textContent==='Desconectar').click()`)
  await waitFor(`document.querySelector('[role=dialog]')`)
  await evaluate(`document.querySelector('.dialog-card__actions button:last-child').click()`)
  await waitFor(`document.querySelector('.calendar-integration__status')?.textContent==='Desconectado' && !document.querySelector('[role=dialog]')`)
  await waitFor(`document.querySelector('.availability-summary')?.textContent.includes('salvo na agenda da plataforma')`)
  assert.equal(await evaluate(`document.querySelector('#google-calendar-selection')===null`),true)

  await evaluate(`sessionStorage.qaLead=JSON.stringify({id:1,name:'Lead QA',email:'lead@example.test',phone:'11999999999',status:'NEW',source:'FORM',createdAt:new Date().toISOString(),allowedTransitions:['INTERESTED'],allowedCorrections:[]})`)
  await visit('/admin/leads','ADMIN')
  await waitFor(`document.querySelectorAll('.lead-filters select:first-child option').length===9 && document.querySelector('.lead-row')`)
  assert.equal(await evaluate(`document.querySelector('.lead-status').textContent`),'Novo lead')
  await evaluate(`const select=document.querySelector('.lead-row__action select');select.value='INTERESTED';select.dispatchEvent(new Event('change',{bubbles:true}))`)
  assert.equal(await evaluate(`document.querySelectorAll('.lead-column').length`),8)
  assert.equal(await evaluate(`document.querySelector('.lead-status').textContent`),'Novo lead')
  await evaluate(`Array.from(document.querySelectorAll('.lead-row__action button')).find(button=>button.textContent==='Mover').click()`)
  await waitFor(`document.querySelector('.lead-status')?.textContent==='Contato realizado'`)
  await evaluate(`Array.from(document.querySelectorAll('.lead-row__action button')).find(button=>button.textContent==='Histórico').click()`)
  await waitFor(`document.querySelector('.lead-history li')`)
  assert.equal(await evaluate(`document.querySelector('.lead-history').textContent.includes('Novo lead → Contato realizado') && document.querySelector('.lead-history').textContent.includes('Alteração administrativa')`),true)
  // Native drag and drop uses the same persisted transition as the keyboard/mobile action.
  await evaluate(`const card=document.querySelector('.lead-card'),dt=new DataTransfer();card.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:dt}))`)
  await waitFor(`document.querySelector('.lead-column--allowed')`)
  await evaluate(`document.querySelector('.lead-column--allowed').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:new DataTransfer()}))`)
  await waitFor(`document.querySelector('.lead-status')?.textContent==='Aula experimental agendada'`)
  // A disconnected provider stays visibly unavailable, even with a saved template.
  await evaluate(`document.querySelector('.lead-column header button').click()`)
  await waitFor(`document.querySelector('[role=dialog]')`)
  assert.equal(await evaluate(`document.querySelector('[role=dialog]').textContent.includes('E-mail indisponível')`),true)
  await evaluate(`for(const [selector,value] of [['input:not([type=checkbox])','Olá {{nome}}'],['textarea','Mensagem de teste']]) {const input=document.querySelector('.dialog-card '+selector);Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input),'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));}`)
  await evaluate(`document.querySelector('.dialog-card input[type=checkbox]').click()`)
  await evaluate(`document.querySelector('.dialog-card__actions button:last-child').click()`)
  await waitFor(`!document.querySelector('[role=dialog]') && JSON.parse(sessionStorage.qaAutomations)[0].enabled`)
  assert.equal(await evaluate(`document.querySelector('.lead-column header button').textContent.includes('Inativas')`),true)
  await evaluate(`Array.from(document.querySelectorAll('.lead-row__action button')).find(button=>button.textContent.startsWith('Comunicações')).click()`)
  await waitFor(`document.querySelector('[role=dialog]')`)
  assert.equal(await evaluate(`document.querySelector('.dialog-card__actions button:last-child').disabled`),true)
  await evaluate(`const input=document.querySelector('.dialog-card textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,'Consentimento por escrito em formulário');input.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.dialog-card input[type=checkbox]').click()`)
  await evaluate(`document.querySelector('.dialog-card__actions button:last-child').click()`)
  await waitFor(`!document.querySelector('[role=dialog]') && document.querySelector('.lead-card')?.textContent.includes('Comunicações: autorizadas')`)
  await evaluate(`{const select=document.querySelector('.lead-filters select');select.value='LOST';select.dispatchEvent(new Event('change',{bubbles:true}))}`)
  await waitFor(`document.querySelectorAll('.lead-column').length===1 && !document.querySelector('.lead-card')`)
  await evaluate(`{const select=document.querySelector('.lead-filters select');select.value='';select.dispatchEvent(new Event('change',{bubbles:true}))}`)
  await waitFor(`document.querySelectorAll('.lead-column').length===8 && document.querySelector('.lead-card')`)
  await evaluate(`Array.from(document.querySelectorAll('.lead-card button')).find(button=>button.textContent==='Selecionar plano').click()`)
  await waitFor(`document.querySelector('[role=dialog] select')`)
  await evaluate(`{const select=document.querySelector('.dialog-card select');select.value='2';select.dispatchEvent(new Event('change',{bubbles:true}))}`)
  await evaluate(`document.querySelector('.dialog-card__actions button:last-child').click()`)
  await waitFor(`document.querySelector('.lead-row__plan')?.textContent.includes('Trimestral')`)
  assert.equal(await evaluate(`JSON.parse(sessionStorage.qaLead).status`),'SCHEDULED')
  await evaluate(`sessionStorage.qaLead=JSON.stringify({...JSON.parse(sessionStorage.qaLead),status:'CONVERTED',enrolled:true,convertedUserId:1})`)
  await visit('/admin/leads','ADMIN')
  await waitFor(`document.querySelector('.lead-card')`)
  await evaluate(`Array.from(document.querySelectorAll('.lead-card button')).find(button=>button.textContent==='Selecionar plano').click()`)
  await waitFor(`document.querySelector('.dialog-card input[type=checkbox]')`)
  await evaluate(`document.querySelector('.dialog-card input[type=checkbox]').click()`)
  await evaluate(`document.querySelector('.dialog-card__actions button:last-child').click()`)
  await waitFor(`document.querySelector('.lead-row__plan')?.textContent.includes('Vínculo do aluno:')`)
  for (const width of [320,390,768,1440]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false})
    assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true,`Lead stages overflow at ${width}`)
  }
  await visit('/admin/planos','ADMIN')
  await waitFor(`document.querySelectorAll('.plan-card').length===2`)
  await evaluate(`Array.from(document.querySelectorAll('button')).find(button=>button.textContent==='Novo plano').click()`)
  await waitFor(`document.querySelector('.plan-form')`)
  for (const width of [320,390,768,1440]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false})
    assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true,`Plan editor overflow at ${width}`)
  }
  await evaluate(`{const input=document.querySelector('.plan-form input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'Plano QA');input.dispatchEvent(new Event('input',{bubbles:true}))}`)
  await evaluate(`document.querySelector('.plan-form').requestSubmit()`)
  await waitFor(`!document.querySelector('.plan-form') && document.querySelectorAll('.plan-card').length===3`)
  await evaluate(`Array.from(document.querySelectorAll('button')).find(button=>button.textContent==='Editar Plano QA').click()`)
  await waitFor(`document.querySelector('.plan-form')`)
  await evaluate(`{const input=Array.from(document.querySelectorAll('.plan-form label')).find(label=>label.textContent.includes('Mensalidade')).querySelector('input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'299.99');input.dispatchEvent(new Event('input',{bubbles:true}))}`)
  await evaluate(`document.querySelector('.plan-form').requestSubmit()`)
  await waitFor(`!document.querySelector('.plan-form') && JSON.parse(sessionStorage.qaPlans).some(plan=>plan.priceCents===29999)`)
  await visit('/planos')
  await waitFor(`document.querySelectorAll('.plan-card').length===3`)
  assert.equal(await evaluate(`document.querySelectorAll('.plan-price').length`),1)
  assert.equal(await evaluate(`document.querySelector('.plan-card').textContent.includes('sem contrato')`),true)
  await noAdminRequests()
  await evaluate(`Array.from(document.querySelectorAll('.plan-card button')).find(button=>button.textContent==='Tenho interesse em Trimestral').click()`)
  await waitFor(`document.querySelector('#lead-plan')?.value==='2'`)
  assert.equal(await evaluate('location.pathname'),'/planos')
  await evaluate(`for(const [selector,value] of [['#lead-name','Visitante sem cadastro'],['#lead-email','visitor@example.test'],['#lead-phone','11988888888']]) {const input=document.querySelector(selector);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));}`)
  await evaluate(`document.querySelector('.lead-capture__form').requestSubmit()`)
  await waitFor(`document.querySelector('.lead-capture [role=status]')?.textContent.includes('Interesse registrado')`)
  assert.equal(await evaluate('JSON.parse(sessionStorage.qaPublicLead).planId'),2)
  assert.equal(await evaluate(`qaCalls.some(call=>call.url.includes('/auth/register')||call.url.includes('/bookings'))`),false)
  for (const width of [320,390,768,1440]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false})
    assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true,`Public plans overflow at ${width}`)
  }
  await visit('/')
  await waitFor(`document.querySelector('#lead-plan')?.options.length===4`)
  await evaluate(`for(const [selector,value] of [['#lead-name','Primeiro contato'],['#lead-email','contact@example.test'],['#lead-phone','11988888888']]) {const input=document.querySelector(selector);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));}`)
  await evaluate(`document.querySelector('.lead-capture__form').requestSubmit()`)
  await waitFor(`document.querySelector('.lead-capture [role=status]')?.textContent.includes('Interesse registrado')`)
  assert.equal(await evaluate(`Object.hasOwn(JSON.parse(sessionStorage.qaPublicLead),'planId')`),false)
  await visit('/minha-conta','STUDENT')
  await waitFor(`document.querySelector('[aria-labelledby="student-plan-title"]')?.textContent.includes('Trimestral')`)
  await visit('/admin/financeiro','ADMIN')
  await waitFor(`document.querySelectorAll('.billing-form').length===2`)
  assert.equal(await evaluate(`document.body.textContent.includes('Rotina automática desativada') && document.body.textContent.includes('Envio de e-mail indisponível')`),true)
  await evaluate(`{const form=document.querySelectorAll('.billing-form')[1],select=form.querySelector('select');select.value='1';select.dispatchEvent(new Event('change',{bubbles:true}));const input=form.querySelector('input[type=date]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'2027-01-10');input.dispatchEvent(new Event('input',{bubbles:true}));}`)
  await evaluate(`document.querySelectorAll('.billing-form')[1].requestSubmit()`)
  await waitFor(`document.querySelector('.billing-invoice')?.textContent.includes('Em aberto')`)
  await evaluate(`{const form=document.querySelector('.billing-form');for(const [selector,value] of [['input:not([type=number]):not([type=checkbox])','pix-tests@example.test'],['input[type=number]','2']]){const input=form.querySelector(selector);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));}form.querySelector('input[type=checkbox]').click();}`)
  await evaluate(`document.querySelector('.billing-form').requestSubmit()`)
  await waitFor(`JSON.parse(sessionStorage.qaBillingSettings||'{}').enabled===true`)
  await waitFor(`Array.from(document.querySelectorAll('button')).find(button=>button.textContent==='Processar vencimentos agora')?.disabled===false`)
  await evaluate(`Array.from(document.querySelectorAll('button')).find(button=>button.textContent==='Processar vencimentos agora').click()`)
  await waitFor(`document.querySelector('.billing-invoice')?.textContent.includes('Novas reservas bloqueadas')`)
  assert.equal(await evaluate(`document.querySelector('.billing-invoice').textContent.includes('Falhou')`),true)
  for (const width of [320,390,768,1440]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false})
    assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true,`Finance UI overflow at ${width}`)
  }
  await visit('/minha-conta/financeiro','STUDENT')
  await waitFor(`document.querySelector('[aria-label="Minhas mensalidades"]')?.textContent.includes('Novas reservas bloqueadas')`)
  assert.equal(await evaluate(`document.querySelector('[aria-label="Minhas mensalidades"]').textContent.includes('pix-tests@example.test')`),true)
  await visit('/agendar','STUDENT')
  await waitFor(`document.querySelector('.schedule-feedback')?.textContent.includes('pendência financeira')`)
  await visit('/admin/financeiro','ADMIN')
  await waitFor(`document.querySelector('.billing-invoice button')`)
  await evaluate(`document.querySelector('.billing-invoice button').click()`)
  await waitFor(`document.querySelector('[role=dialog] textarea')`)
  assert.equal(await evaluate(`document.querySelector('.dialog-card__actions button:last-child').disabled`),true)
  await evaluate(`{const input=document.querySelector('.dialog-card textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,'Pagamento conferido pelo professor');input.dispatchEvent(new Event('input',{bubbles:true}));}`)
  await evaluate(`document.querySelector('.dialog-card__actions button:last-child').click()`)
  await waitFor(`!document.querySelector('[role=dialog]') && document.querySelector('.billing-invoice')?.textContent.includes('Pago')`)
  await visit('/minha-conta/financeiro','STUDENT')
  await waitFor(`document.querySelector('[aria-label="Minhas mensalidades"] .billing-invoice')?.textContent.includes('Pago')`)
  assert.equal(await evaluate(`document.querySelector('[aria-label="Minhas mensalidades"]').textContent.includes('Novas reservas bloqueadas')`),false)

  await visit('/minha-conta/seguranca')
  await waitFor(`document.querySelector('a[href="/login?redirect=%2Fminha-conta%2Fseguranca"]')`)
  assert.equal(await evaluate(`qaCalls.some(call => ['/bookings/me','/billing/me','/account/plan'].some(path => call.url.endsWith(path)))`), false)
  await evaluate(`document.querySelector('a[href="/login?redirect=%2Fminha-conta%2Fseguranca"]').click()`)
  await submitLogin('STUDENT')
  await waitFor(`document.querySelector('#current-password')`)
  await visit('/minha-conta', 'ADMIN')
  await waitFor(`document.querySelector('#account-email') && document.querySelector('#current-password')`)
  assert.equal(await evaluate(`Boolean(document.querySelector('.student-area'))`), false)

  const studentSections = [
    ['visao-geral', '/minha-conta', 'Olá, Aluno!', '.student-next time'],
    ['minhas-aulas', '/minhas-aulas', 'Minhas aulas', '.lesson-card__actions'],
    ['historico', '/minha-conta/historico', 'Histórico de aulas', '.lesson-card--history'],
    ['financeiro', '/minha-conta/financeiro', 'Financeiro', '.billing-invoice'],
    ['plano', '/minha-conta/plano', 'Meu plano', '.plan-details'],
    ['perfil', '/minha-conta/perfil', 'Meu perfil', '#account-email'],
    ['seguranca', '/minha-conta/seguranca', 'Segurança', '#current-password'],
  ]
  const goToStudentSection = async (path) => {
    await evaluate(`{
      const menu = document.querySelector('.student-menu');
      if (menu.getClientRects().length && menu.getAttribute('aria-expanded') === 'false') menu.click();
      document.querySelector('#student-navigation a[href="${path}"]').click();
    }`)
    await waitFor(`location.pathname === '${path}' && document.querySelector('#student-navigation a[aria-current=page]')?.getAttribute('href') === '${path}'`)
  }
  const pressKey = async (key, code, keyCode, extra = {}) => {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode, ...extra })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode })
  }
  await evaluate(`delete sessionStorage.qaLessons; delete sessionStorage.qaAssignment`)
  await visit('/minhas-aulas', 'STUDENT')
  await waitFor(`document.querySelector('#student-content').textContent.includes('Nenhuma próxima aula')`)
  await goToStudentSection('/minha-conta/historico')
  await waitFor(`document.querySelector('#student-content').textContent.includes('Nenhum registro no histórico')`)
  await goToStudentSection('/minha-conta/plano')
  await waitFor(`document.querySelector('#student-content').textContent.includes('Nenhum plano vinculado')`)
  await evaluate(`sessionStorage.qaLessonsError = 'true'`)
  await visit('/minhas-aulas', 'STUDENT')
  await waitFor(`document.querySelector('#student-content [role=alert]')?.textContent.includes('Agenda temporariamente indisponível')`)
  await evaluate(`delete sessionStorage.qaLessonsError; document.querySelector('.student-empty button').click()`)
  await waitFor(`document.querySelector('#student-content').textContent.includes('Nenhuma próxima aula')`)

  await evaluate(`{
    const at = (hours) => new Date(Date.now() + hours * 3600000).toISOString();
    const day = at(96).slice(0,10);
    sessionStorage.qaStudentName = 'Aluno de demonstração';
    sessionStorage.qaAvailableSlots = JSON.stringify([
      {id:31, startsAt:day+'T20:00:00Z', durationMinutes:60}, {id:32, startsAt:at(120), durationMinutes:45}
    ]);
    sessionStorage.qaLessons = JSON.stringify([
      {bookingId:11, slotId:30, startsAt:day+'T18:00:00Z', durationMinutes:60, status:'BOOKED', type:'REGULAR'},
      {bookingId:12, startsAt:at(-72), durationMinutes:60, status:'COMPLETED', type:'TRIAL'},
      {bookingId:13, startsAt:at(6), durationMinutes:45, status:'BOOKED', type:'REGULAR'},
      {bookingId:15, startsAt:at(-48), durationMinutes:45, status:'CANCELLED', type:'REGULAR'}
    ]);
    sessionStorage.qaAssignment = JSON.stringify({plan:{name:'Inglês em conversação',kind:'TERM',periodMonths:3,lessonsPerWeek:2,hoursPerWeek:2,maxLessonMinutes:60,priceCents:35000}});
    sessionStorage.qaOlderInvoices = JSON.stringify([
      {id:50, planName:'Inglês em conversação', dueDate:'2026-11-10', amountCents:35000, status:'OVERDUE', events:[], paidAt:null}
    ]);
  }`)
  await visit('/agendar?slotId=32', 'STUDENT')
  await waitFor(`document.querySelector('dialog[open] h2')?.textContent === 'Confirmar agendamento'`)
  await evaluate(`document.querySelector('.dialog-card__actions button:last-child').click()`)
  await waitFor(`document.querySelector('.schedule-feedback')?.textContent.includes('Aula experimental reservada')`)
  assert.equal(await evaluate(`qaCalls.filter(call=>call.url.endsWith('/bookings') && call.method==='POST').length`), 1)
  assert.deepEqual(await evaluate(`JSON.parse(sessionStorage.qaLessons).filter(lesson => [11,14].includes(lesson.bookingId)).map(lesson=>lesson.slotId)`), [30,32])
  await visit('/minhas-aulas', 'STUDENT')
  await waitFor(`document.querySelectorAll('.lesson-card').length === 3`)
  assert.equal(await evaluate(`Array.from(document.querySelectorAll('.lesson-card:first-child .lesson-card__rule')).length`), 1)
  assert.equal(await evaluate(`document.querySelector('.lesson-card__actions button').disabled`), true)
  const openAction = (index) => evaluate(`document.querySelectorAll('.lesson-card__actions')[1].children[${index}].click()`)
  const bookingsBeforeMove = await evaluate(`JSON.parse(sessionStorage.qaLessons)`)
  const originButton = await evaluate(`{
    const button=document.querySelectorAll('.lesson-card__actions')[1].children[0];
    button.scrollIntoView({block:'center'});
    const rect=button.getBoundingClientRect();
    ({x:rect.left+rect.width/2,y:rect.top+rect.height/2});
  }`)
  await send('Input.dispatchMouseEvent', { type:'mousePressed', ...originButton, button:'left', clickCount:1 })
  await send('Input.dispatchMouseEvent', { type:'mouseReleased', ...originButton, button:'left', clickCount:1 })
  await waitFor(`document.querySelector('dialog[open] .booking-picker')`)
  assert.equal(await evaluate(`location.pathname`), '/minhas-aulas')
  assert.equal(await evaluate(`document.querySelector('dialog h2').textContent`), 'Remarcar aula')
  assert.equal(await evaluate(`Boolean(document.querySelector('main a[href="/agendar"]'))`), false)
  assert.equal(await evaluate(`document.activeElement.closest('dialog') !== null`), true)
  await pressKey('Tab', 'Tab', 9)
  assert.equal(await evaluate(`document.activeElement.closest('dialog') !== null`), true)
  assert.equal(await evaluate(`document.querySelector('.dialog-card__actions button:last-child').disabled`), true)
  if (!await evaluate(`Boolean(document.querySelector('dialog .booking-time'))`)) {
    await evaluate(`document.querySelector('dialog [aria-label="Próximo mês"]').click()`)
  }
  await evaluate(`document.querySelector('dialog .booking-time').click()`)
  await evaluate(`document.querySelector('.dialog-card__actions button:last-child').click()`)
  await waitFor(`document.querySelector('dialog h2')?.textContent==='Revisar remarcação'`)
  assert.equal(await evaluate(`document.querySelector('dialog').textContent.includes('15:00') && document.querySelector('dialog').textContent.includes('17:00')`), true)
  assert.equal(await evaluate(`qaCalls.some(call=>['POST','PATCH'].includes(call.method)&&call.url.includes('/bookings'))`), false)
  await evaluate(`{
    const confirm=document.querySelector('.dialog-card__actions button:last-child');
    confirm.click();confirm.click();
  }`)
  await waitFor(`document.querySelector('.student-feedback')?.textContent.includes('remarcada') && document.querySelectorAll('.lesson-card').length === 3`)
  assert.equal(await evaluate(`JSON.parse(sessionStorage.qaLessons).find(lesson => lesson.bookingId === 11).slotId`), 31)
  assert.deepEqual(await evaluate(`qaCalls.filter(call=>['POST','PATCH'].includes(call.method)&&call.url.includes('/bookings')).map(call=>[call.method,new URL(call.url,location.origin).pathname])`), [['PATCH','/api/bookings/11/reschedule']])
  assert.deepEqual(await evaluate(`JSON.parse(sessionStorage.qaLessons).filter(lesson=>lesson.bookingId!==11)`), bookingsBeforeMove.filter(lesson=>lesson.bookingId!==11))
  assert.deepEqual(await evaluate(`JSON.parse(sessionStorage.qaAvailableSlots).map(slot=>slot.id).sort()`), [30,32])
  await evaluate(`document.querySelectorAll('.lesson-card__actions')[1].children[1].focus()`)
  await pressKey(' ', 'Space', 32, { text: ' ' })
  await waitFor(`document.querySelector('dialog[open] h2')?.textContent === 'Cancelar esta reserva?'`)
  await pressKey('Escape', 'Escape', 27)
  await waitFor(`!document.querySelector('dialog[open]')`)
  assert.equal(await evaluate(`document.activeElement === document.querySelectorAll('.lesson-card__actions')[1].children[1]`), true)
  await openAction(1)
  await waitFor(`document.querySelector('dialog[open]')`)
  await evaluate(`document.querySelector('.dialog-card__actions button:last-child').click()`)
  await waitFor(`document.querySelector('.student-feedback')?.textContent.includes('cancelada') && document.querySelectorAll('.lesson-card').length === 2`)
  assert.equal(await evaluate(`JSON.parse(sessionStorage.qaLessons).find(lesson => lesson.bookingId === 11).status`), 'CANCELLED')
  await evaluate(`{
    delete sessionStorage.qaAvailableSlots;
    document.querySelectorAll('.lesson-card__actions')[1].children[0].click();
  }`)
  await waitFor(`document.querySelector('[role=dialog]')?.textContent.includes('Nenhum novo horário')`)
  assert.equal(await evaluate(`document.querySelector('.dialog-card__actions button:last-child').disabled`), true)
  await evaluate(`document.querySelector('.dialog-card__actions button').click()`)
  await waitFor(`!document.querySelector('[role=dialog]')`)
  await goToStudentSection('/minha-conta/historico')
  await waitFor(`document.querySelector('.lesson-card--history')`)
  assert.match(await evaluate(`document.querySelector('.lessons-list').textContent`), /Cancelada/)
  assert.match(await evaluate(`document.querySelector('.lessons-list').textContent`), /Concluída/)
  assert.match(await evaluate(`document.querySelector('.lessons-list').textContent`), /Cancelada por você/)
  assert.equal(await evaluate(`document.querySelector('.lesson-card__actions')`), null)
  await evaluate(`document.querySelector('.lesson-history-filter select').focus()`)
  await pressKey('End','End',35)
  await waitFor(`document.querySelector('.lesson-history-filter select').value==='CANCELLED'`)
  assert.equal(await evaluate(`document.querySelectorAll('.lesson-status--completed').length`), 0)
  await evaluate(`{
    sessionStorage.qaAvailableSlots=JSON.stringify([JSON.parse(sessionStorage.qaReleased)]);
    document.querySelector('main a[href="/agendar"]').click();
  }`)
  await waitFor(`location.pathname==='/agendar' && document.querySelector('.booking-picker')`)
  if (!await evaluate(`Boolean(document.querySelector('.booking-time'))`)) {
    await evaluate(`document.querySelector('[aria-label="Próximo mês"]').click()`)
  }
  await waitFor(`document.querySelector('.booking-time')?.textContent.includes('17:00')`)
  await goToStudentSection('/minha-conta/historico')
  await goToStudentSection('/minha-conta/financeiro')
  await evaluate('history.back()')
  await waitFor(`document.querySelector('#student-content h1').textContent === 'Histórico de aulas'`)
  await evaluate('history.forward()')
  await waitFor(`document.querySelector('#student-content h1').textContent === 'Financeiro'`)
  await evaluate('window.qaReloadMarker = true')
  await send('Page.reload')
  await waitFor(`!window.qaReloadMarker && document.querySelector('#student-content h1')?.textContent === 'Financeiro' && document.querySelector('.billing-invoice')`)
  await evaluate(`Array.from(document.querySelectorAll('.billing-student button')).find(button => button.textContent === 'Mais mensalidades').click()`)
  await waitFor(`document.querySelectorAll('.billing-invoice').length === 2`)
  assert.match(await evaluate(`document.querySelector('.billing-invoice:last-child').textContent`), /Em atraso/)

  await goToStudentSection('/minha-conta/perfil')
  await evaluate(`{
    const input = document.querySelector('#account-email');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'aluno@example.test');
    input.dispatchEvent(new Event('input',{bubbles:true}));
    input.form.requestSubmit();
  }`)
  await waitFor(`document.querySelector('.account-form [role=status]')?.textContent.includes('atualizados')`)
  await goToStudentSection('/minha-conta/seguranca')
  assert.equal(await evaluate(`document.querySelector('#current-password').autocomplete`), 'current-password')
  assert.equal(await evaluate(`document.querySelector('#new-password').autocomplete`), 'new-password')
  await evaluate(`{
    for (const [id, value] of [['current-password','test-old-password'],['new-password','test-new-password'],['confirm-password','test-other-password']]) {
      const input = document.getElementById(id);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);
      input.dispatchEvent(new Event('input',{bubbles:true}));
    }
    document.querySelector('.account-form').requestSubmit();
  }`)
  await waitFor(`document.querySelector('.account-form [role=alert]')?.textContent.includes('não confere')`)
  assert.equal(await evaluate(`qaCalls.some(call => call.url.endsWith('/account/password'))`), false)
  await evaluate(`{
    const input = document.querySelector('#confirm-password');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'test-new-password');
    input.dispatchEvent(new Event('input',{bubbles:true}));
    input.form.requestSubmit();
  }`)
  await waitFor(`document.querySelector('.account-form [role=status]')?.textContent.includes('Senha alterada')`)
  assert.equal(await evaluate(`Array.from(document.querySelectorAll('.account-form input')).every(input => !input.value)`), true)
  await goToStudentSection('/minha-conta/perfil')
  assert.equal(await evaluate(`document.querySelector('#account-email').value`), 'aluno@example.test')

  const screenshots = new Map()
  const capture = process.env.STUDENT_QA_SCREENSHOTS
  for (const width of [320, 375, 390, 768, 1024, 1440, 1920]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false })
    if (width < 900) {
      await evaluate(`document.querySelector('.student-menu').focus()`)
      await pressKey(' ', 'Space', 32, { text: ' ' })
      assert.equal(await evaluate(`document.querySelector('.student-menu').getAttribute('aria-expanded')`), 'true')
      await pressKey('Escape', 'Escape', 27)
      assert.equal(await evaluate(`document.querySelector('.student-menu').getAttribute('aria-expanded')`), 'false')
    }
    for (const [name, path, heading, content] of studentSections) {
      await goToStudentSection(path)
      await waitFor(`document.querySelector('${content}')`)
      assert.equal(await evaluate(`document.querySelector('#student-content h1').textContent`), heading)
      assert.equal(await evaluate(`document.activeElement === document.querySelector('#student-content h1')`), true)
      assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `${path} overflow at ${width}px`)
      assert.equal(await evaluate(`document.querySelector('.student-top').getBoundingClientRect().bottom <= document.querySelector('#student-content').getBoundingClientRect().top`), true)
      assert.equal(await evaluate(`Array.from(document.querySelectorAll('#student-content a.button, #student-content button.button')).every(control => control.getBoundingClientRect().height >= 44)`), true)
      if (name === 'financeiro') assert.equal(await evaluate(`document.querySelectorAll('.billing-invoice').length`), 2)
      if (capture && [390, 768, 1440].includes(width)) {
        await evaluate('document.fonts.ready.then(() => true)')
        const { cssContentSize } = await send('Page.getLayoutMetrics')
        const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true,
          clip: { x: 0, y: 0, width, height: cssContentSize.height, scale: 1 } })
        screenshots.set(`${name}-${width}.png`, data)
      }
    }
  }
  assert.deepEqual((await send('Accessibility.getFullAXTree')).nodes.filter(node => !node.ignored && node.role?.value === 'heading' && node.properties?.some(property => property.name === 'level' && property.value.value === 1)).map(node => node.name.value), ['Segurança'])
  assert.ok(await evaluate(`{
    const luminance = (color) => color.match(/[0-9]+/g).slice(0, 3).map(value => value / 255)
      .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
      .reduce((total, value, index) => total + value * [.2126, .7152, .0722][index], 0);
    const active = getComputedStyle(document.querySelector('#student-navigation a[aria-current="page"]'));
    const [low, high] = [luminance(active.color), luminance(active.backgroundColor)].sort((a, b) => a - b);
    (high + .05) / (low + .05) >= 4.5;
  }`))
  await evaluate(`document.querySelector('.student-skip').focus()`)
  await pressKey('Enter', 'Enter', 13, { text: String.fromCharCode(13) })
  assert.equal(await evaluate(`document.activeElement.id`), 'student-content')
  assert.equal(await evaluate(`qaCalls.filter(call=>call.url.endsWith('/bookings/me')).length <= 2`), true)
  await evaluate(`document.querySelector('.student-signout').click()`)
  await waitFor(`location.pathname === '/login' && document.querySelector('#login-title')`)
  await evaluate(`sessionStorage.qaStudentName = 'Aluno'.repeat(25)`)
  await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 900, deviceScaleFactor: 1, mobile: false })
  await visit('/minha-conta', 'STUDENT')
  await waitFor(`document.querySelector('#student-content h1')?.textContent.length > 100`)
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'Long first name overflows at 320px')
  await evaluate(`delete sessionStorage.qaStudentName`)
  await send('Emulation.clearDeviceMetricsOverride')

  await evaluate(`{
    const future = new Date(Date.now() + 3600000);
    const student = {name:'Aluno de teste', email:'conta-administrativa-de-teste@example.test', phone:'11999999999'};
    const base = {startsAt:future.toISOString(), durationMinutes:60, calendarConflict:true};
    sessionStorage.qaSchedule = JSON.stringify([
      {...base, id:21, status:'BOOKED', type:'REGULAR', booking:{student}, calendarImport:{state:'CHANGED'}, calendarSync:'PENDING'},
      {...base, id:22, status:'AVAILABLE'},
      {...base, id:23, status:'AVAILABLE', calendarConflict:false, calendarImport:{state:'MISSING'}}
    ]);
  }`)
  await visit('/admin/agenda', 'ADMIN')
  await waitFor(`document.querySelector('.admin-calendar-layout[data-view=calendar]') && document.querySelector('#admin-schedule-results[aria-busy=false]')`)
  if (!await evaluate(`Boolean(document.querySelector('.admin-day-marks'))`)) {
    await evaluate(`document.querySelector('[aria-label="Próximo mês"]').click()`)
  }
  await waitFor(`document.querySelector('.admin-day-marks')`)
  const adminDay = await evaluate(`document.querySelector('.admin-day-marks').closest('button').dataset.date`)
  assert.match(await evaluate(`document.querySelector('.admin-day-marks').closest('button').getAttribute('aria-label')`), /Indisponível por conflito: 1.*Importados: 2/)
  await evaluate(`document.querySelector('.admin-day-marks').closest('button').click()`)
  await waitFor(`document.querySelector('.admin-slot__conflict')`)
  await assertRenderedFont('#admin-day-title', 'Playfair Display', 600)
  assert.match(await evaluate(`document.querySelector('.admin-schedule__count').textContent`), /3 horários na data selecionada.*2 de origem Google Calendar/s)
  await evaluate(`document.querySelector('.admin-schedule__toolbar > .button').click()`)
  assert.equal(await evaluate(`document.querySelector('.availability-form .booking-date[aria-pressed=true]').dataset.date`), adminDay)
  assert.equal(await evaluate(`document.activeElement.id`), 'availability-heading')
  assert.equal(await evaluate(`document.querySelector('#slot-start').value`), '')
  assert.match(await evaluate(`document.querySelector('.availability-existing').textContent`), /Indisponível por conflito/)
  assert.equal(await evaluate(`document.querySelector('.availability-form .booking-date[aria-pressed=true]').dataset.available`), 'true')
  await evaluate(`{
    const first=JSON.parse(sessionStorage.qaSchedule)[0];
    const input=document.querySelector('#slot-start');
    const time=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(first.startsAt));
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,time);
    input.dispatchEvent(new Event('input',{bubbles:true}));
  }`)
  await waitFor(`document.querySelector('#availability-time-problem')?.textContent.includes('sobrepõe') && document.querySelector('.availability-form button[type=submit]').disabled`)
  await evaluate(`{
    const input=document.querySelector('#slot-start');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'');
    input.dispatchEvent(new Event('input',{bubbles:true}));
  }`)
  await evaluate(`document.querySelector('.admin-create-column details summary').click()`)
  await evaluate(`document.querySelector('.admin-schedule__toolbar .booking-toggle button:last-child').click()`)
  await waitFor(`document.querySelector('.admin-slot__conflict')`)
  assert.match(await evaluate(`document.querySelector('.admin-slot__conflict').textContent`), /O horário não está sendo oferecido aos alunos/)
  assert.equal(await evaluate(`document.querySelector('.admin-slot__conflict').closest('article').querySelector('.schedule-status--available') === null`), true)
  const freeCounts = `[
    document.querySelectorAll('.admin-schedule-tabs button')[1].querySelector('span').textContent,
    document.querySelectorAll('.admin-summary strong')[1].textContent
  ]`
  assert.deepEqual(await evaluate(freeCounts), ['0', '0'])
  for (const width of [1440, 768, 375, 320]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false })
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `Agenda overflow at ${width}px`)
    assert.equal(await evaluate(`Array.from(document.querySelectorAll('.admin-slot')).every(card => {
      const bounds = card.getBoundingClientRect();
      const elements = Array.from(card.querySelectorAll('.admin-slot__time, .admin-slot__badges > *, .admin-slot__details, .admin-slot__actions button'));
      const rects = elements.map(el => el.getBoundingClientRect());
      return rects.every((rect, index) => rect.width > 0 && rect.left >= bounds.left && rect.right <= bounds.right &&
        rects.slice(index + 1).every(other => rect.right <= other.left || other.right <= rect.left || rect.bottom <= other.top || other.bottom <= rect.top));
    })`), true, `Card contents overflow or overlap at ${width}px`)
  }
  assert.equal(await evaluate(`new Set(Array.from(document.querySelector('.admin-slot__badges').children, el => el.getBoundingClientRect().top)).size > 1`), true)
  await evaluate(`{
    sessionStorage.qaSchedule = JSON.stringify(JSON.parse(sessionStorage.qaSchedule).map(slot => slot.id === 22 ? {...slot, calendarConflict:false} : slot));
    for (const tick of qaTimers.values()) tick();
  }`)
  await waitFor(`!document.querySelector('.admin-slot__conflict') && document.querySelectorAll('.admin-schedule-tabs button')[1].querySelector('span').textContent === '1'`)
  assert.deepEqual(await evaluate(freeCounts), ['1', '1'])
  assert.equal(await evaluate(`document.querySelectorAll('.admin-slot .schedule-status--available').length`), 1)
  await evaluate(`document.querySelector('.admin-slot .schedule-status--available').closest('article').querySelector('.admin-slot__actions button').click()`)
  await waitFor(`document.querySelector('.admin-slot .schedule-status--blocked') && document.querySelectorAll('.admin-summary strong')[1].textContent==='0'`)
  await evaluate(`document.querySelector('.admin-slot .schedule-status--blocked').closest('article').querySelector('.admin-slot__actions button').click()`)
  await waitFor(`document.querySelector('.admin-slot .schedule-status--available') && document.querySelectorAll('.admin-summary strong')[1].textContent==='1'`)
  await evaluate(`[...document.querySelectorAll('.admin-slot__actions button')].find(button=>button.textContent==='Cancelar reserva').click()`)
  await waitFor(`document.querySelector('dialog[open] #cancellation-reason')`)
  await pressKey('Escape', 'Escape', 27)
  await waitFor(`!document.querySelector('dialog[open]')`)
  await evaluate(`[...document.querySelectorAll('.admin-slot__actions button')].find(button=>button.textContent==='Concluir aula').click()`)
  await waitFor(`JSON.parse(sessionStorage.qaSchedule).some(slot=>slot.id===21 && slot.status==='COMPLETED')`)
  await evaluate(`document.querySelector('.admin-schedule__toolbar .booking-toggle button:first-child').click()`)
  assert.equal(await evaluate(`document.querySelector('.booking-date[aria-pressed=true]').dataset.date`), adminDay)
  await evaluate(`document.querySelector('[aria-label="Próximo mês"]').click()`)
  assert.notEqual(await evaluate(`document.querySelector('.booking-date[aria-pressed=true]').dataset.date.slice(0,7)`), adminDay.slice(0,7))
  await evaluate(`document.querySelector('.booking-current').click()`)
  await evaluate(`document.querySelector('.admin-schedule__toolbar > .button').click()`)
  assert.equal(await evaluate(`Array.from(document.querySelectorAll('.availability-form .booking-date'))
    .filter(day=>day.dataset.date<document.querySelector('.availability-form [aria-current=date]').dataset.date).every(day=>day.disabled)`), true)
  await evaluate(`document.querySelector('.availability-form [aria-label="Próximo mês"]').click()`)
  await evaluate(`document.querySelector('.availability-form .booking-date[aria-pressed=true]').focus()`)
  await pressKey('ArrowRight','ArrowRight',39)
  await pressKey('Enter','Enter',13,{text:String.fromCharCode(13)})
  const dateForCreation = await evaluate(`document.querySelector('.availability-form .booking-date[aria-pressed=true]').dataset.date`)
  assert.equal(dateForCreation.slice(-2), '02')
  await evaluate(`document.querySelector('.availability-form input[value="45"]').click()`)
  await evaluate(`Array.from(document.querySelectorAll('.availability-times button')).find(button=>button.textContent==='08:00').click()`)
  await waitFor(`document.querySelector('.availability-summary').textContent.includes('08:00–08:45')`)
  assert.equal(await evaluate(`document.querySelector('#slot-start').value`), '08:00')
  for (const width of [320, 390, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false })
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `Form overflow at ${width}px`)
    assert.equal(await evaluate(`{
      const calendar=document.querySelector('.availability-form .booking-month').getBoundingClientRect();
      const config=document.querySelector('.availability-config').getBoundingClientRect();
      config.left>=calendar.right;
    }`), width >= 900)
  }
  const setCustomTime = (time) => evaluate(`{
    const input=document.querySelector('#slot-start');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(time)});
    input.dispatchEvent(new Event('input',{bubbles:true}));
  }`)
  await setCustomTime('24:00')
  await waitFor(`document.querySelector('#availability-time-problem')?.textContent.includes('horário válido')`)
  await setCustomTime('23:45')
  await waitFor(`document.querySelector('.availability-summary').textContent.includes('23:45–00:30 do dia seguinte')`)
  await evaluate(`sessionStorage.qaAdminCreateError='true';document.querySelector('.availability-form').requestSubmit()`)
  await waitFor(`document.querySelector('.availability-form [role=alert]')?.textContent.includes('ocupado durante a confirmação')`)
  const creationCalls = `qaCalls.filter(call=>call.method==='POST'&&call.url.endsWith('/admin/schedule')).length`
  const previousCreations = await evaluate(creationCalls)
  await evaluate(`{
    delete sessionStorage.qaAdminCreateError;
    const form=document.querySelector('.availability-form');
    form.requestSubmit();
    form.requestSubmit();
  }`)
  await waitFor(`sessionStorage.qaAdminCreatedPayload`)
  assert.equal(await evaluate(`JSON.parse(sessionStorage.qaAdminCreatedPayload).startsAt`), `${dateForCreation}T23:45:00-03:00`)
  assert.equal(await evaluate(`JSON.parse(sessionStorage.qaAdminCreatedPayload).durationMinutes`), 45)
  assert.equal(await evaluate(creationCalls), previousCreations + 1)
  await send('Emulation.clearDeviceMetricsOverride')

  await visit('/descadastro#lead=1&token=isolated-test-token')
  await waitFor(`Array.from(document.querySelectorAll('button')).some(button=>button.textContent==='Confirmar descadastro')`)
  assert.equal(await evaluate(`qaCalls.some(call=>call.url.includes('/lead-messages/unsubscribe'))`),false)
  await evaluate(`Array.from(document.querySelectorAll('button')).find(button=>button.textContent==='Confirmar descadastro').click()`)
  await waitFor(`document.body.textContent.includes('Descadastro concluído')`)
  assert.equal(await evaluate('location.hash'),'')
  assert.equal(await evaluate(`qaCalls.filter(call=>call.url.includes('/lead-messages/unsubscribe')&&call.method==='POST').length`),1)

  await evaluate(`{
    const start = new Date(Date.now() + 30 * 60000);
    const target = new Date(Date.now() + 48 * 3600000);
    sessionStorage.qaAvailableSlots = JSON.stringify([
      {id:71, startsAt:start.toISOString(), durationMinutes:45, status:'AVAILABLE'},
      {id:72, startsAt:target.toISOString(), durationMinutes:60, status:'AVAILABLE'}
    ]);
    sessionStorage.qaScheduleError = 'true';
  }`)
  await visit('/agendar', 'STUDENT')
  await waitFor(`document.querySelector('.booking-state')?.textContent.includes('Não foi possível consultar')`)
  assert.equal(await evaluate(`Boolean(document.querySelector('.booking-date[data-available=true]'))`), false)
  await evaluate(`delete sessionStorage.qaScheduleError; document.querySelector('.booking-state button').click()`)
  await waitFor(`document.querySelector('.student-area .booking-picker__layout[data-view=calendar] .booking-time')`)
  assert.ok(await evaluate(`Boolean(document.querySelector('.booking-date[aria-current=date]'))`))
  assert.equal(await evaluate(`document.querySelectorAll('.booking-date:not(:disabled)[tabindex="0"]').length`), 1)
  assert.equal(await evaluate(`document.querySelectorAll('.booking-date:disabled').length`),
    (await evaluate(`Number(document.querySelector('.booking-date[aria-current=date]').textContent)`)) - 1)
  await evaluate(`document.querySelector('.booking-date[tabindex="0"]').focus()`)
  const focusedDate = await evaluate(`document.activeElement.dataset.date`)
  await pressKey('ArrowRight', 'ArrowRight', 39)
  assert.notEqual(await evaluate(`document.activeElement.dataset.date`), focusedDate)
  await pressKey(' ', 'Space', 32, { text:' ' })
  assert.equal(await evaluate(`document.activeElement.getAttribute('aria-pressed')`), 'true')
  assert.equal(await evaluate(`Boolean(document.querySelector('.booking-summary'))`), false)
  await evaluate(`document.querySelector('[aria-label="Próximo mês"]').click()`)
  await evaluate(`document.querySelector('[aria-label="Próximo mês"]').click()`)
  await waitFor(`document.querySelector('.booking-empty')?.textContent.includes('Nenhum horário neste mês')`)
  assert.equal(await evaluate(`Boolean(document.querySelector('.booking-time'))`), false)
  await evaluate(`document.querySelector('.booking-current').click()`)
  await evaluate(`document.querySelector('.booking-time').click()`)
  await waitFor(`document.querySelector('.booking-summary')`)
  const selected = await evaluate(`document.querySelector('.booking-summary time, .booking-summary p').textContent`)
  await evaluate(`document.querySelector('.booking-toggle button:last-child').click()`)
  assert.equal(await evaluate(`document.querySelector('.booking-picker__layout').dataset.view`), 'list')
  assert.equal(await evaluate(`document.querySelector('.booking-summary p').textContent`), selected)
  await evaluate(`{
    sessionStorage.qaBookingConflict='true';
    document.querySelector('.booking-summary button').click();
  }`)
  await waitFor(`document.querySelector('dialog[open]')`)
  await evaluate(`document.querySelector('dialog .dialog-card__actions button:last-child').click()`)
  await waitFor(`document.querySelector('.schedule-feedback[role=alert]')?.textContent.includes('não está mais disponível') && document.querySelector('.booking-picker')`)
  assert.equal(await evaluate(`Boolean(document.querySelector('.booking-summary'))`), false)
  assert.equal(await evaluate(`JSON.parse(sessionStorage.qaLessons || '[]').some(lesson=>lesson.slotId === 71)`), false)
  await evaluate(`delete sessionStorage.qaBookingConflict`)
  await visit('/minhas-aulas', 'STUDENT')
  await waitFor(`document.querySelectorAll('.lesson-card__actions').length >= 2`)
  const originalLessons = await evaluate('sessionStorage.qaLessons')
  await evaluate(`document.querySelectorAll('.lesson-card__actions')[1].children[0].click()`)
  await waitFor(`document.querySelector('dialog .booking-picker')`)
  if (!await evaluate(`Boolean(document.querySelector('dialog .booking-time'))`)) {
    await evaluate(`document.querySelector('dialog [aria-label="Próximo mês"]').click()`)
  }
  await evaluate(`{
    document.querySelector('dialog .booking-time').click();
    sessionStorage.qaBookingConflict = 'true';
  }`)
  await evaluate(`document.querySelector('dialog .dialog-card__actions button:last-child').click()`)
  await waitFor(`document.querySelector('dialog h2')?.textContent==='Revisar remarcação'`)
  await evaluate(`document.querySelector('dialog .dialog-card__actions button:last-child').click()`)
  await waitFor(`document.querySelector('dialog [role=alert]')?.textContent.includes('reserva original foi mantida')`)
  assert.equal(await evaluate('sessionStorage.qaLessons'), originalLessons)
  await evaluate(`delete sessionStorage.qaBookingConflict; document.querySelector('dialog .dialog-card__actions button').click()`)
  await evaluate(`sessionStorage.qaAvailableSlots = JSON.stringify([{id:72,startsAt:new Date(Date.now()+48*3600000),durationMinutes:60}]); sessionStorage.qaExpiredBooking = 'true'`)
  await visit('/agendar?slotId=72', 'STUDENT')
  await waitFor(`document.querySelector('dialog[open]')`)
  await evaluate(`document.querySelector('dialog .dialog-card__actions button:last-child').click()`)
  await waitFor(`location.pathname === '/login' && new URLSearchParams(location.search).get('slotId') === '72'`)
  await waitFor(`document.querySelector('.auth-session-notice')?.textContent.includes('sessão expirou')`)
  await evaluate(`delete sessionStorage.qaExpiredBooking`)
  await visit('/cadastro?redirect=/agendar&slotId=72')
  await waitFor(`document.querySelector('.auth-form button[type=submit]')?.disabled === false`)
  await evaluate(`{
    for (const [id,value] of [['register-name','Aluno de teste'],['register-email','cadastro@example.test'],['register-phone','11999999999'],['register-password','demo-password']]) {
      const input = document.getElementById(id);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);
      input.dispatchEvent(new Event('input',{bubbles:true}));
    }
    document.querySelector('.auth-form').requestSubmit();
  }`)
  await waitFor(`location.pathname === '/agendar' && location.search === '?slotId=72' && document.querySelector('.student-area')`)
  await visit('/forgot-password')
  await waitFor(`document.querySelector('#forgot-password-email')`)
  await evaluate(`{
    const input = document.querySelector('#forgot-password-email');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'recuperacao@example.test');
    input.dispatchEvent(new Event('input',{bubbles:true}));
    input.form.requestSubmit();
  }`)
  await waitFor(`document.querySelector('.auth-form [role=status]')?.textContent.includes('Se houver uma conta associada')`)

  const globalCapture = process.env.GLOBAL_QA_SCREENSHOTS
  if (globalCapture) {
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  }
  const globalScreenshots = new Map()
  async function captureGlobal(name, width) {
    if (!globalCapture || ![390, 768, 1440].includes(width)) return
    await evaluate('document.fonts.ready.then(() => true)')
    await evaluate(`{
      const originals = [];
      const walker = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const redacted = node.nodeValue.replaceAll('Douglas', 'Professor').replace(/[0-9]{10,11}/g, '[telefone omitido]');
        if (redacted !== node.nodeValue) {
          originals.push([node, node.nodeValue]);
          node.nodeValue = redacted;
        }
      }
      const fields = [...document.querySelectorAll('input[type=tel], input[type=password]')].map(input => [input, input.value]);
      fields.forEach(([input]) => { input.value = ''; });
      const privacy = document.createElement('style');
      privacy.textContent = '.teacher-portrait__image, .home-visual__image { filter: blur(16px); }';
      document.head.append(privacy);
      window.restoreCapturePrivacy = () => {
        originals.forEach(([node,value])=>{node.nodeValue=value;});
        fields.forEach(([input,value])=>{input.value=value;});
        privacy.remove();
      };
    }`)
    try {
      const { cssContentSize } = await send('Page.getLayoutMetrics')
      const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true,
        clip: { x: 0, y: 0, width, height: cssContentSize.height, scale: 1 } })
      globalScreenshots.set(`${name}-${width}.png`, data)
    } finally {
      await evaluate('window.restoreCapturePrivacy()')
    }
  }
  const auditRoutes = [
    ['inicio', '/', '', '.home-hero__title'], ['planos', '/planos', '', '.plan-card'],
    ['metodo', '/metodo', '', 'main h1'], ['como-funciona', '/como-funciona', '', 'main h1'],
    ['conteudos', '/conteudos', '', 'main h1'], ['sobre', '/sobre', '', 'main h1'],
    ['login', '/login', '', '#login-title'], ['cadastro', '/cadastro', '', 'main form'],
    ['recuperacao', '/forgot-password', '', 'main form'], ['nova-senha', '/reset-password', '', 'main h1'],
    ['erro-404', '/404', '', 'main h1'], ['preferencias', '/descadastro', '', 'main .state-panel'],
    ['agendamento-publico', '/agendar', '', '.booking-days'],
    ['admin-login', '/admin/login', '', '#login-title'],
    ['admin-agenda', '/admin/agenda', 'ADMIN', '.admin-calendar-layout .booking-days'],
    ['admin-funil', '/admin/leads', 'ADMIN', '.lead-board'],
    ['admin-planos', '/admin/planos', 'ADMIN', 'main .plan-card'],
    ['admin-financeiro', '/admin/financeiro', 'ADMIN', 'main form'],
    ['admin-conta', '/minha-conta', 'ADMIN', '#account-email'],
    ...studentSections.map(([name, path, , selector])=>[`aluno-${name}`,path,'STUDENT',selector]),
    ['agendamento-aluno', '/agendar?slotId=72', 'STUDENT', '.booking-days'],
  ]
  for (const [name, path, role, selector] of auditRoutes) {
    await visit(path, role)
    await waitFor(`location.pathname === '${path.split('?')[0]}' && document.querySelector('${selector}')`)
    if (await evaluate(`Boolean(document.querySelector('main h1'))`)) await assertRenderedFont('main h1', 'Playfair Display', 700)
    if (name === 'agendamento-aluno') {
      await waitFor(`document.querySelector('dialog[open]')`)
      for (const width of [390, 768, 1440]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false })
        await captureGlobal('confirmacao', width)
      }
      await evaluate(`document.querySelector('dialog .dialog-card__actions button').click()`)
      await waitFor(`!document.querySelector('dialog[open]')`)
    }
    for (const width of [320, 375, 390, 414, 768, 1024, 1280, 1440, 1920]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false })
      assert.equal(await evaluate('document.querySelectorAll("main").length'), 1, `${name} main landmark`)
      const viewport = await evaluate(`({
        width: innerWidth,
        scroll: document.documentElement.scrollWidth,
        overflow: [...document.querySelectorAll('main *')].filter(el => el.getBoundingClientRect().right > innerWidth + 1)
          .slice(0, 8).map(el => el.className)
      })`)
      assert.ok(viewport.scroll <= viewport.width, `${name} out of viewport at ${width}px: ${JSON.stringify(viewport)}`)
      await captureGlobal(name, width)
    }
    if (name === 'agendamento-aluno') {
      await evaluate(`document.querySelector('.booking-toggle button:last-child').click()`)
      for (const width of [390, 768, 1440]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false })
        await captureGlobal('agendamento-lista', width)
      }
    }
    if (name === 'aluno-minhas-aulas') {
      await evaluate(`Array.from(document.querySelectorAll('.lesson-card__actions button:first-child')).find(button=>!button.disabled).click()`)
      await waitFor(`document.querySelector('dialog .booking-picker')`)
      for (const width of [390, 768, 1440]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false })
        assert.equal(await evaluate(`document.querySelector('dialog').getBoundingClientRect().height < innerHeight`), true)
        assert.equal(await evaluate(`document.querySelector('dialog .dialog-card__content').getBoundingClientRect().bottom <=
          document.querySelector('dialog .dialog-card__actions').getBoundingClientRect().top`), true)
        await captureGlobal('remarcacao', width)
      }
      await pressKey('Escape', 'Escape', 27)
    }
    if (name === 'admin-agenda' && globalCapture) {
      await evaluate(`document.querySelector('.admin-schedule__toolbar .booking-toggle button:last-child').click()`)
      for (const width of [390, 768, 1440]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false })
        await captureGlobal('admin-agenda-lista', width)
      }
    }
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 568, height: 320, deviceScaleFactor: 1, mobile: false })
  await evaluate(`document.documentElement.style.fontSize = '125%'`)
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'Landscape schedule at 125% text')
  await send('Emulation.clearDeviceMetricsOverride')
  assert.deepEqual(exceptions, [])
  if (capture) {
    mkdirSync(capture, { recursive: true })
    for (const [name, data] of screenshots) writeFileSync(join(capture, name), Buffer.from(data, 'base64'), { flag: 'wx' })
  }
  if (globalCapture) {
    mkdirSync(globalCapture, { recursive: true })
    for (const [name, data] of globalScreenshots) writeFileSync(join(globalCapture, name), Buffer.from(data, 'base64'), { flag: 'wx' })
  }
})
