import test from 'node:test';
import assert from 'node:assert/strict';
import { createCheckoutLiveApi } from '../payments/checkout-live.mjs';
import { createLivePilotPreviewApi } from '../payments/live-pilot-preview.mjs';

const ID='af91d4b0-d844-4a37-a71e-05f939a04f83';
const env={FIREBASE_PROJECT_ID:'circ-coimbra',LIVE_CHECKOUT_ENABLED:'true',EUPAGO_LIVE_API_KEY:'live-key',FIREBASE_PAYMENTS_SERVICE_ACCOUNT:'configured',
  EUPAGO_LIVE_WEBHOOK_KEY:'webhook-key',EUPAGO_LIVE_CHANNEL:'CIRC 2027',TOCONLINE_OAUTH_CLIENT_ID:'client',
  TOCONLINE_OAUTH_CLIENT_SECRET:'secret',TOCONLINE_OAUTH_URL:'https://oauth.example.test',TOCONLINE_API_URL:'https://api.example.test/api',TOCONLINE_SESSION_KEY:'session-key'};
const claims={sub:'admin',email:'circ.chuc@gmail.com',email_verified:true};
const selection={profile:'external',congressMode:'onsite',morningCourse:false,afternoonCourse:false,dinnerQuantity:0};
const profile={name:'Pessoa Teste',mobile:'+351 912 345 678',taxNumber:'203821432',billingAddress:'Rua Teste 1',billingPostalCode:'3030-471',billingCity:'Coimbra',billingCountry:'Portugal'};
const capacityLimits={onsite:400,morningCourse:170,afternoonCourse:170};
const capacityFor=(paid={})=>({limits:{...capacityLimits},paid:{onsite:0,morningCourse:0,afternoonCourse:0,...paid},
  remaining:Object.fromEntries(Object.entries(capacityLimits).map(([key,limit])=>[key,Math.max(0,limit-(paid[key]||0))]))});

function fixture({identity=claims,date='2026-11-15T12:00:00Z',context={},onCreate,capacityEnabled}={}){
  let registration=null,payment=null,providerCalls=0,currentCapacity=capacityFor(),capacityError=null,reservationError=null,reservations=0;
  const currentProfile=structuredClone(profile);
  const store={
    registrationId:`circ-2027-${identity.sub}`,
    registration:async()=>({data:registration,version:registration?'r2':null}),
    payment:async id=>({data:id===ID?payment:null,version:payment?'p2':null}),
    primaryPayment:async()=>payment?{id:ID,data:structuredClone(payment),version:'p2'}:null,
    context:async()=>({uid:identity.sub,emailVerified:true,guards:[],...context}),
    profile:async()=>({data:currentProfile,version:'u1'}),
    capacity:async()=>{if(capacityError)throw capacityError;return structuredClone(currentCapacity);},
    createPendingPrimary:async({registration:r,payment:p})=>{reservations++;if(reservationError)throw reservationError;registration=structuredClone(r);payment=structuredClone(p);return{registrationVersion:'r1',paymentVersion:'p1'};},
    updatePendingProvider:async({registration:r,payment:p})=>{registration=structuredClone(r);payment=structuredClone(p);return{registrationVersion:'r2',paymentVersion:'p2'};},
    updatePayment:async(id,p)=>{payment=structuredClone(p);return{data:payment,version:'p2'};},
  };
  const api=createCheckoutLiveApi({
    verify:async()=>identity,tokenProvider:async()=> 'service-token',storeFactory:()=>store,
    providerFactory:()=>({createPayment:async input=>{providerCalls++;return onCreate?onCreate(input):{reference:'123456789',entity:'12345'};}}),
    now:()=> date,capacityEnabled,
  });
  const previewApi=createLivePilotPreviewApi({verify:async()=>identity,tokenProvider:async()=> 'service-token',storeFactory:()=>store,now:()=>date});
  const req=(path,body)=>new Request(`https://circ.local/api/checkout/live${path}`,{method:body===undefined?'GET':'POST',
    headers:{Authorization:'Bearer user-token',Origin:'https://circ.local',...(body===undefined?{}:{'Content-Type':'application/json'})},
    ...(body===undefined?{}:{body:JSON.stringify(body)})});
  return{call:(path,body,configuration=env)=>api(req(path,body),configuration),
    preview:async(configuration=env,selected='external')=>await(await previewApi(req('/pilot-preview',{profile:selected}),configuration)).json(),
    setDate:value=>{date=value;},
    setCapacity:paid=>{currentCapacity=capacityFor(paid);},setCapacityError:error=>{capacityError=error;},
    setReservationError:error=>{reservationError=error;},reservations:()=>reservations,
    profile:()=>currentProfile,providerCalls:()=>providerCalls,payment:()=>payment,registration:()=>registration};
}

test('billing readiness is an authenticated read of required personal and fiscal fields even without configured payment providers',async()=>{
  const f=fixture({identity:{sub:'participant',email:'participant@example.test',email_verified:true}});
  const disabled={FIREBASE_PROJECT_ID:env.FIREBASE_PROJECT_ID,LIVE_CHECKOUT_ENABLED:'false'};
  const response=await f.call('/billing-readiness',undefined,disabled);assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{ready:true,issues:[]});assert.match(response.headers.get('Cache-Control'),/no-store/);
  assert.equal(f.providerCalls(),0);assert.equal(f.reservations(),0);assert.equal(f.registration(),null);
  f.profile().name='Ana';f.profile().billingName='Entidade de Faturação';delete f.profile().billingCity;
  const invalid=await f.call('/billing-readiness',undefined,disabled);assert.equal(invalid.status,200);
  const data=await invalid.json();assert.equal(data.ready,false);assert.deepEqual(data.issues,['billing-city-required','profile-name-required']);
  assert.ok(!JSON.stringify(data).includes('Entidade'));assert.equal(f.providerCalls(),0);assert.equal(f.reservations(),0);
  const unverified=fixture({identity:{...claims,email_verified:false}});
  assert.equal((await unverified.call('/billing-readiness',undefined,disabled)).status,403);
});

test('minimum field readiness agrees with quote admission and never creates a payment for incomplete billing',async()=>{
  for(const [field,value,issue] of [['name','Ana','profile-name-required'],['taxNumber','203821431','billing-tax-number-invalid'],
    ['billingAddress','','billing-address-required'],['billingPostalCode','3000','billing-postcode-invalid'],
    ['billingCity','','billing-city-required'],['billingCountry','','billing-country-unmapped']]){
    const f=fixture({date:'2026-11-15T12:00:00Z'});f.profile()[field]=value;
    const readiness=await(await f.call('/billing-readiness')).json();assert.equal(readiness.ready,false);assert.ok(readiness.issues.includes(issue));
    const response=await f.call('/quote',{selection});assert.equal(response.status,409);
    assert.equal((await response.json()).error,field==='name'?'profile-incomplete':'billing-customer-unconfirmed');
    assert.equal(f.providerCalls(),0);assert.equal(f.reservations(),0);assert.equal(f.registration(),null);
  }
});

test('missing or incomplete contact blocks quotes and new orders, including after a valid quote',async()=>{
  for(const mobile of [undefined,'','9145458','+351 9145458']){
    const f=fixture(),q=await(await f.call('/quote',{selection})).json();
    f.profile().mobile=mobile;
    const readiness=await(await f.call('/billing-readiness')).json();
    assert.equal(readiness.ready,false);assert.ok(readiness.issues.includes('profile-phone-required'));
    for(const [path,input] of [['/quote',{selection}],['/orders',{id:ID,selection,stamp:q.stamp,billingStamp:q.billingStamp,method:'multibanco'}]]){
      const response=await f.call(path,input);assert.equal(response.status,409);
      assert.equal((await response.json()).error,'profile-phone-required');
    }
    assert.equal(f.providerCalls(),0);assert.equal(f.reservations(),0);
  }
});

test('international contact is accepted and existing orders remain readable and idempotent after contact is removed',async()=>{
  const f=fixture();f.profile().mobile='+44 7700 900123';
  const q=await(await f.call('/quote',{selection})).json();
  const input={id:ID,selection,stamp:q.stamp,billingStamp:q.billingStamp,method:'multibanco'};
  assert.equal((await f.call('/orders',input)).status,201);
  delete f.profile().mobile;
  assert.equal((await f.call(`/orders/${ID}`)).status,200);
  assert.equal((await f.call('/orders',input)).status,200);
  assert.equal(f.providerCalls(),1);assert.equal(f.reservations(),1);
});

test('capacity summary exposes paid totals and vacancies independently of payment-provider activation',async()=>{
  const f=fixture({capacityEnabled:true});f.setCapacity({onsite:400,morningCourse:170,afternoonCourse:169});
  const response=await f.call('/capacity',undefined,{FIREBASE_PROJECT_ID:env.FIREBASE_PROJECT_ID,LIVE_CHECKOUT_ENABLED:'false'});
  assert.equal(response.status,200);assert.deepEqual(await response.json(),capacityFor({onsite:400,morningCourse:170,afternoonCourse:169}));
  assert.equal(f.providerCalls(),0);assert.equal(f.reservations(),0);
});

test('finite selection capacity matrix blocks full options before any payment request while virtual remains unlimited',async()=>{
  for(const [selected,paid,status,unavailable] of [
    [selection,{onsite:400},409,['onsite']],
    [{...selection,congressMode:'virtual'},{onsite:400,morningCourse:170,afternoonCourse:170},200,[]],
    [{...selection,congressMode:'virtual',morningCourse:true},{morningCourse:170},409,['morningCourse']],
    [{...selection,congressMode:'courses-only',morningCourse:true},{morningCourse:170},409,['morningCourse']],
    [{...selection,congressMode:'courses-only',afternoonCourse:true},{afternoonCourse:170},409,['afternoonCourse']],
    [{...selection,morningCourse:true,afternoonCourse:true},{onsite:400,morningCourse:170,afternoonCourse:170},409,['onsite','morningCourse','afternoonCourse']],
    [{...selection,morningCourse:true,afternoonCourse:true},{onsite:399,morningCourse:169,afternoonCourse:169},200,[]],
  ]){
    const f=fixture({capacityEnabled:true});f.setCapacity(paid);
    const response=await f.call('/quote',{selection:selected});assert.equal(response.status,status);
    const result=await response.json();if(status===409){assert.equal(result.error,'capacity-full');assert.deepEqual(result.unavailable,unavailable);}
    else assert.equal(result.quote.selection.congressMode,selected.congressMode);
    assert.equal(f.providerCalls(),0);assert.equal(f.reservations(),0);assert.equal(f.registration(),null);
  }
});

test('capacity changes after a quote or at atomic reservation cannot create a provider payment',async()=>{
  for(const atomic of [false,true]){
    const f=fixture({capacityEnabled:true}),q=await(await f.call('/quote',{selection})).json();
    if(atomic)f.setReservationError(Object.assign(new Error('capacity-full'),{code:'capacity-full',unavailable:['onsite']}));
    else f.setCapacity({onsite:400});
    const response=await f.call('/orders',{id:ID,selection,stamp:q.stamp,billingStamp:q.billingStamp,method:'multibanco'});
    assert.equal(response.status,409);assert.deepEqual(await response.json(),{error:'capacity-full',unavailable:['onsite']});
    assert.equal(f.providerCalls(),0);assert.equal(f.registration(),null);assert.equal(f.payment(),null);assert.equal(f.reservations(),atomic?1:0);
  }
});

test('the live capacity suspension bypasses unavailable counts for quote and order creation',async()=>{
  const f=fixture();
  f.setCapacityError(new Error('capacity query unavailable'));
  const capacity=await f.call('/capacity');
  assert.equal(capacity.status,200);
  assert.deepEqual(await capacity.json(),{enabled:false});

  const selected={...selection,morningCourse:true,afternoonCourse:true,dinnerQuantity:1};
  const quoteResponse=await f.call('/quote',{selection:selected});
  assert.equal(quoteResponse.status,200);
  const {quote,stamp,billingStamp}=await quoteResponse.json();
  assert.deepEqual(quote.selection,{...selected,courseAffiliation:'external'});
  assert.equal(f.providerCalls(),0);

  const input={id:ID,selection:selected,stamp,billingStamp,method:'multibanco'};
  assert.equal((await f.call('/orders',input)).status,201);
  assert.equal((await f.call('/orders',input)).status,200);
  assert.equal(f.providerCalls(),1);
  assert.equal(f.reservations(),1);
});

test('an existing payment remains recoverable and idempotent when capacity becomes full or unavailable',async()=>{
  for(const paid of [false,true]){
    const f=fixture({identity:{sub:'participant',email:'participant@example.test',email_verified:true},capacityEnabled:true});
    const q=await(await f.call('/quote',{selection})).json(),input={id:ID,selection,stamp:q.stamp,billingStamp:q.billingStamp,method:'multibanco'};
    assert.equal((await f.call('/orders',input)).status,201);
    if(paid){Object.assign(f.payment(),{status:'paid',paidAt:'2026-11-15T12:01:00Z',transactionId:'paid-proof'});f.registration().status='confirmed';f.registration().payment.status='paid';}
    f.setCapacity({onsite:400});assert.equal((await f.call('/orders',input)).status,200);f.setCapacityError(new Error('capacity unavailable'));
    for(const path of ['/primary-order',`/orders/${ID}`]){
      const response=await f.call(path,undefined,{...env,LIVE_CHECKOUT_ENABLED:'false'});assert.equal(response.status,200);
      const order=(await response.json()).order;assert.equal(order.id,ID);assert.equal(order.status,paid?'paid':'pending');
    }
    assert.equal(f.providerCalls(),1);assert.equal(f.reservations(),1);
  }
});

test('real bank transfer creates recoverable frozen instructions without contacting EuPago',async()=>{
  const f=fixture({identity:{sub:'participant',email:'participant@example.test',email_verified:true},date:'2026-11-15T12:00:00Z'});
  const configuration={...env,LIVE_BANK_TRANSFER_ENABLED:'true'};
  const config=await(await f.call('/config',undefined,configuration)).json();
  assert.deepEqual(config.methods,['multibanco','bank_transfer']);
  const q=await(await f.call('/quote',{selection},configuration)).json();
  const data={id:ID,selection,stamp:q.stamp,billingStamp:q.billingStamp,method:'bank_transfer'};
  const response=await f.call('/orders',data,configuration);assert.equal(response.status,201);
  const order=(await response.json()).order;
  assert.equal(order.method,'bank_transfer');assert.equal(order.reference,ID);assert.equal(order.status,'pending');
  assert.equal(order.bankTransfer.status,'awaiting_transfer');assert.match(order.bankTransfer.iban,/^PT50\d{21}$/);
  assert.equal(order.bankTransfer.payee,'Associação Hemisfério Disciplinado');assert.equal(order.bankTransfer.paymentReference,ID);
  assert.equal(f.payment().provider,'internal_bank_transfer');assert.equal(f.payment().billingSnapshot.customer_tax_registration_number,'203821432');
  assert.equal(f.registration().payment.method,'bank_transfer');assert.equal(f.registration().payment.reference,ID);
  assert.equal(f.providerCalls(),0);assert.equal((await f.call('/orders',data,configuration)).status,200);
  f.payment().bankTransfer.reports=[{note:'private-administrative-detail'}];
  const recovered=await f.call('/primary-order',undefined,{...configuration,LIVE_BANK_TRANSFER_ENABLED:'false',LIVE_CHECKOUT_ENABLED:'false'});
  assert.equal(recovered.status,200);assert.ok(!(await recovered.text()).includes('private-administrative-detail'));
  assert.equal(f.providerCalls(),0);
});

test('bank activation is explicit and an unconfirmed MB WAY fiscal mapping cannot be bypassed by flags or request fields',async()=>{
  for(const [method,extra,configuration] of [
    ['bank_transfer',{},env],
    ['mbway',{phone:'911111111'},{...env,LIVE_MBWAY_ENABLED:'true',TOCONLINE_MBWAY_PAYMENT_MECHANISM:'MB'}],
  ]){
    const f=fixture({identity:{sub:'participant',email:'participant@example.test',email_verified:true},date:'2026-11-15T12:00:00Z'});
    const q=await(await f.call('/quote',{selection},configuration)).json();
    const response=await f.call('/orders',{id:ID,selection,stamp:q.stamp,billingStamp:q.billingStamp,method,...extra},configuration);
    assert.equal(response.status,409);assert.equal((await response.json()).error,'payment-method-unavailable');
    assert.equal(f.registration(),null);assert.equal(f.providerCalls(),0);
    assert.deepEqual((await(await f.call('/config',undefined,configuration)).json()).methods,['multibanco']);
  }
});

test('method-specific telephone fields are rejected before reservation',async()=>{
  for(const fields of [{method:'mbway'},{method:'mbway',phone:'+351911111111'},{method:'mbway',phone:'811111111'},{method:'multibanco',phone:'911111111'},{method:'bank_transfer',phone:'911111111'}]){
    const f=fixture({date:'2026-11-15T12:00:00Z'});const q=await(await f.call('/quote',{selection})).json();
    const response=await f.call('/orders',{id:ID,selection,stamp:q.stamp,billingStamp:q.billingStamp,...fields},{...env,LIVE_BANK_TRANSFER_ENABLED:'true'});
    assert.equal(response.status,400);assert.equal(f.providerCalls(),0);assert.equal(f.registration(),null);
  }
});

test('a paid callback overtaking a failed creation response cannot be rolled back to creation_unknown',async()=>{
  let f;
  f=fixture({date:'2026-11-15T12:00:00Z',onCreate:async()=>{
    Object.assign(f.payment(),{status:'paid',transactionId:'777',reference:'123456789',fiscalStatus:'issued'});
    f.registration().status='confirmed';
    throw Object.assign(new Error('transport'),{uncertain:true});
  }});
  const q=await(await f.call('/quote',{selection})).json();
  const response=await f.call('/orders',{id:ID,selection,stamp:q.stamp,billingStamp:q.billingStamp,method:'multibanco'});
  assert.equal(response.status,200);assert.equal((await response.json()).order.status,'paid');
  assert.equal(f.payment().fiscalStatus,'issued');assert.equal(f.registration().status,'confirmed');assert.equal(f.providerCalls(),1);
});

test('admin pilot creates one real pending Multibanco order with frozen billing data',async()=>{
  const f=fixture();
  const q=await f.preview();
  assert.equal(q.quote.amountCents,9500);
  const response=await f.call('/orders',{id:ID,selection,stamp:q.stamp,billingStamp:q.billingStamp,pilotConfirmation:'CRIAR REFERENCIA REAL',method:'multibanco',pilotAcknowledged:true});
  assert.equal(response.status,201);
  const data=await response.json();
  assert.equal(data.order.reference,'123456789');
  assert.equal(f.providerCalls(),1);
  assert.equal(f.payment().environment,'production');
  assert.equal(f.payment().billingSnapshot.customer_tax_registration_number,'203821432');
  assert.equal(f.registration().isTest,false);
  assert.equal(f.registration().status,'submitted');
});

test('same order UUID is idempotent and never creates a second provider reference',async()=>{
  const f=fixture();
  const q=await f.preview();
  const body={id:ID,selection,stamp:q.stamp,billingStamp:q.billingStamp,pilotConfirmation:'CRIAR REFERENCIA REAL',method:'multibanco',pilotAcknowledged:true};
  assert.equal((await f.call('/orders',body)).status,201);
  // Match the ordering changes possible after a Firestore round-trip.
  f.payment().quote=Object.fromEntries(Object.entries(f.payment().quote).reverse());
  f.payment().quote.selection=Object.fromEntries(Object.entries(f.payment().quote.selection).reverse());
  f.payment().billingSnapshot=Object.fromEntries(Object.entries(f.payment().billingSnapshot).reverse());
  const second=await f.call('/orders',body);
  assert.equal(second.status,200);
  assert.equal((await second.json()).order.reference,'123456789');
  assert.equal(f.providerCalls(),1);
});

const pilotOrder=q=>({id:ID,selection,stamp:q.stamp,billingStamp:q.billingStamp,pilotConfirmation:'CRIAR REFERENCIA REAL',method:'multibanco',pilotAcknowledged:true});

test('admin recovers the existing own production order without browser ID or enabled checkout',async()=>{
  const f=fixture(); const q=await f.preview();
  await f.call('/orders',pilotOrder(q));
  const response=await f.call('/primary-order',undefined,{...env,LIVE_CHECKOUT_ENABLED:'false'});
  assert.equal(response.status,200); assert.match(response.headers.get('Cache-Control'),/no-store/);
  assert.deepEqual((await response.json()).order,{id:ID,kind:'primary',selection:{...selection,courseAffiliation:'external'},status:'pending',amountCents:9500,currency:'EUR',method:'multibanco',
    reference:'123456789',entity:'12345',paidAt:null,fiscalStatus:null});
  assert.equal(f.providerCalls(),1);
});

test('interactive recovery uses the verified administrator session rather than service-account query permissions',async()=>{
  const f=fixture(); const q=await f.preview(); await f.call('/orders',pilotOrder(q));
  const api=createCheckoutLiveApi({verify:async()=>claims,
    tokenProvider:()=>assert.fail('recovery must not request service credentials'),
    providerFactory:()=>assert.fail('recovery must not contact a payment provider'),
    storeFactory:({uid,token})=>{
      assert.equal(uid,claims.sub); assert.equal(token,'admin-session');
      return {registrationId:`circ-2027-${uid}`,registration:async()=>({data:f.registration()}),
        payment:async()=>({data:f.payment()}),primaryPayment:async()=>({id:ID,data:f.payment()})};
    },
  });
  const response=await api(new Request('https://circ.local/api/checkout/live/primary-order',
    {headers:{Authorization:'Bearer admin-session'}}),{...env,LIVE_CHECKOUT_ENABLED:'false'});
  assert.equal(response.status,200);
  assert.equal((await response.json()).order.reference,'123456789');
});

test('recovery refuses other accounts, sandbox records, mismatched registrations and absent orders',async()=>{
  const participant=fixture({identity:{...claims,email:'participant@example.test'}});
  assert.equal((await participant.call('/primary-order',undefined,env)).status,404);
  const absent=fixture(); assert.equal((await absent.call('/primary-order',undefined,env)).status,404);
  assert.equal(absent.providerCalls(),0);
  for(const [field,value] of [['userId','another-user'],['environment','sandbox'],['id','different-id'],
    ['registrationId','another-registration'],['reference','999999999'],['amountCents',1]]){
    const f=fixture(); const q=await f.preview(); await f.call('/orders',pilotOrder(q));
    f.payment()[field]=value;
    assert.equal((await f.call('/primary-order',undefined,env)).status,409);
    assert.equal(f.providerCalls(),1);
  }
  const f=fixture(); const q=await f.preview(); await f.call('/orders',pilotOrder(q));
  f.registration().isTest=true;
  assert.equal((await f.call('/primary-order',undefined,env)).status,409);
});

test('billing changed after preview is rejected before reserving a registration or contacting EuPago',async()=>{
  const f=fixture(); const q=await f.preview();
  f.profile().billingAddress='Outra morada 2';
  const response=await f.call('/orders',pilotOrder(q));
  assert.equal(response.status,409);
  assert.equal((await response.json()).error,'billing-preview-changed');
  assert.equal(f.providerCalls(),0); assert.equal(f.registration(),null);
});

test('pilot creation requires explicit confirmation, reviewed billing and complete webhook configuration',async()=>{
  for(const changes of [{pilotConfirmation:undefined},{billingStamp:undefined},{pilotConfirmation:'PREVIEW'}]){
    const f=fixture(); const q=await f.preview();
    const response=await f.call('/orders',{...pilotOrder(q),...changes});
    assert.equal(response.status,400); assert.equal(f.providerCalls(),0); assert.equal(f.registration(),null);
  }
  for(const changes of [{EUPAGO_LIVE_WEBHOOK_KEY:''},{EUPAGO_LIVE_CHANNEL:'CIRC 2027 '},{TOCONLINE_SESSION_KEY:''}]){
    const f=fixture(); const q=await f.preview();
    const response=await f.call('/orders',pilotOrder(q),{...env,...changes});
    assert.equal(response.status,503); assert.equal(f.providerCalls(),0); assert.equal(f.registration(),null);
  }
});

test('turning checkout off blocks creation but still allows an owner to recover an existing production order',async()=>{
  const f=fixture(); const q=await f.preview();
  await f.call('/orders',pilotOrder(q));
  const disabled={...env,LIVE_CHECKOUT_ENABLED:'false'};
  assert.equal((await f.call('/orders',pilotOrder(q),disabled)).status,503);
  const result=await f.call(`/orders/${ID}`,undefined,disabled);
  assert.equal(result.status,200); assert.equal((await result.json()).order.reference,'123456789');
  assert.equal(f.providerCalls(),1);
  f.payment().userId='another-user';
  assert.equal((await f.call(`/orders/${ID}`,undefined,disabled)).status,200); // verified administrator may inspect another owner
});

test('public checkout opens on 15 November and requires reviewed billing without pilot fields',async()=>{
  const identity={sub:'user1',email:'participant@example.test',email_verified:true};
  const early=fixture({identity,date:'2026-11-14T23:59:59.999Z'});
  assert.equal((await early.call('/quote',{selection,pilotAcknowledged:true})).status,403);
  assert.equal(early.providerCalls(),0);
  const opened=fixture({identity,date:'2026-11-15T12:00:00Z'});
  const q=await(await opened.call('/quote',{selection})).json();
  assert.equal((await opened.call('/orders',{id:ID,selection,stamp:q.stamp,billingStamp:q.billingStamp,method:'multibanco'})).status,201);
  assert.equal(opened.providerCalls(),1);
});

test('opening gate rejects every new primary and supplementary method before storage, including admin pilot acknowledgements',async()=>{
  for(const identity of [claims,{sub:'participant',email:'participant@example.test',email_verified:true}]){
    for(const privatePilot of [false,true]){
      const configuration={...env,...(privatePilot?{LIVE_PILOT_UNTIL:'2026-11-16T12:00:00Z'}:{})};
      const api=createCheckoutLiveApi({verify:async()=>identity,now:()=> '2026-11-14T23:59:59.999Z',
        tokenProvider:()=>assert.fail('closed checkout must not request service access'),storeFactory:()=>assert.fail('closed checkout must not open storage'),
        providerFactory:()=>assert.fail('closed checkout must not contact EuPago'),stripeFactory:()=>assert.fail('closed checkout must not contact Stripe')});
      for(const kind of ['','/supplementary'])for(const method of ['multibanco','mbway','bank_transfer','stripe_card'])for(const action of ['quote','orders']){
        const response=await api(new Request(`https://circ.local/api/checkout/live${kind}/${action}`,{method:'POST',headers:{Authorization:'Bearer token',Origin:'https://circ.local','Content-Type':'application/json'},
          body:JSON.stringify({id:ID,selection,method,pilotAcknowledged:true,pilotConfirmation:'CRIAR REFERENCIA REAL'})}),configuration);
        assert.equal(response.status,403);assert.equal((await response.json()).error,'registration-not-open');
      }
      const config=await(await api(new Request('https://circ.local/api/checkout/live/config',{headers:{Authorization:'Bearer token'}}),configuration)).json();
      assert.equal(config.enabled,false);assert.equal(config.publicOpen,false);assert.equal(config.pilotAvailable,false);assert.deepEqual(config.methods,[]);
      assert.equal(config.registrationOpenAt,'2026-11-15T00:00:00Z');
    }
  }
});

test('public creation opens at the exact boundary and existing payment reads stay available before opening',async()=>{
  const f=fixture({identity:{sub:'participant',email:'participant@example.test',email_verified:true},date:'2026-11-15T00:00:00Z'});
  const q=await(await f.call('/quote',{selection})).json();
  assert.equal((await f.call('/orders',{id:ID,selection,stamp:q.stamp,billingStamp:q.billingStamp,method:'multibanco'})).status,201);
  assert.equal(f.providerCalls(),1);
  f.setDate('2026-11-14T23:59:59.999Z');
  const read=await f.call(`/orders/${ID}`);assert.equal(read.status,200);assert.equal((await read.json()).order.id,ID);
  assert.equal((await f.call('/primary-order')).status,200);
  assert.equal((await f.call('/orders',{id:ID,selection,stamp:q.stamp,billingStamp:q.billingStamp,method:'multibanco'})).status,403);
  assert.equal(f.providerCalls(),1);assert.equal(f.reservations(),1);
});

test('same UUID with changed quote is rejected as idempotency conflict',async()=>{
  const f=fixture();
  const q=await f.preview();
  await f.call('/orders',{id:ID,selection,stamp:q.stamp,billingStamp:q.billingStamp,pilotConfirmation:'CRIAR REFERENCIA REAL',method:'multibanco',pilotAcknowledged:true});
  const response=await f.call('/orders',{id:ID,selection,stamp:'0'.repeat(64),billingStamp:q.billingStamp,pilotConfirmation:'CRIAR REFERENCIA REAL',method:'multibanco',pilotAcknowledged:true});
  assert.equal(response.status,409);
  assert.equal((await response.json()).error,'idempotency-conflict');
  assert.equal(f.providerCalls(),1);
});

test('live checkout stays disabled unless explicit production flag and credentials are present',async()=>{
  const f=fixture();
  const disabled={...env,LIVE_CHECKOUT_ENABLED:'false'};
  const api=createCheckoutLiveApi({verify:async()=>claims,tokenProvider:async()=> 'service-token',storeFactory:()=>assert.fail('store must not open')});
  const request=new Request('https://circ.local/api/checkout/live/config',{headers:{Authorization:'Bearer token'}});
  const config=await(await api(request,disabled)).json();
  assert.equal(config.enabled,false);
  assert.deepEqual(config.methods,[]);
});

test('admin setup diagnosis works with checkout disabled without contacting providers or storage',async()=>{
  const values={...env,LIVE_CHECKOUT_ENABLED:'false',EUPAGO_LIVE_CHANNEL:'CIRC 2027',
    TOCONLINE_OAUTH_CLIENT_ID:undefined,
    EUPAGO_LIVE_API_KEY:'DO-NOT-EXPOSE-API',EUPAGO_LIVE_WEBHOOK_KEY:'DO-NOT-EXPOSE-HMAC',
    FIREBASE_PAYMENTS_SERVICE_ACCOUNT:'DO-NOT-EXPOSE-JSON',TOCONLINE_OAUTH_CLIENT_SECRET:'DO-NOT-EXPOSE-OAUTH',
    TOCONLINE_SESSION_KEY:'   '};
  const api=createCheckoutLiveApi({verify:async()=>claims,
    tokenProvider:()=>assert.fail('no service authentication'),storeFactory:()=>assert.fail('no storage'),
    providerFactory:()=>assert.fail('no payment provider')});
  const response=await api(new Request('https://circ.local/api/checkout/live/diagnostics',
    {headers:{Authorization:'Bearer admin-token'}}),values);
  assert.equal(response.status,200);
  assert.match(response.headers.get('Cache-Control'),/no-store/);
  const data=await response.json();
  assert.equal(data.liveCheckoutEnabled,false);
  assert.equal(data.externalValidationPerformed,false);
  assert.equal(data.channelMatchesExpected,true);
  assert.equal(data.checks.EUPAGO_LIVE_API_KEY,true);
  assert.equal(data.checks.EUPAGO_LIVE_WEBHOOK_KEY,true);
  assert.equal(data.checks.TOCONLINE_OAUTH_CLIENT_ID,false);
  assert.equal(data.checks.TOCONLINE_SESSION_KEY,false);
  assert.ok(Object.values(data.checks).every(value=>typeof value==='boolean'));
  assert.ok(!JSON.stringify(data).includes('DO-NOT-EXPOSE'));
  const spaced=await(await api(new Request('https://circ.local/api/checkout/live/diagnostics',
    {headers:{Authorization:'Bearer admin-token'}}),{...values,EUPAGO_LIVE_CHANNEL:'CIRC 2027 '})).json();
  assert.equal(spaced.channelMatchesExpected,false);
});

test('setup diagnosis requires an authenticated verified admin and does not enrich public config',async()=>{
  for(const [identity,status] of [[null,401],[{...claims,email_verified:false},403],
    [{...claims,email:'participant@example.test'},403]]){
    const api=createCheckoutLiveApi({verify:async()=>identity,
      tokenProvider:()=>assert.fail('must not access service identity')});
    const response=await api(new Request('https://circ.local/api/checkout/live/diagnostics',
      {headers:identity?{Authorization:'Bearer token'}:{}}),env);
    assert.equal(response.status,status);
    assert.ok(!(await response.text()).includes('checks'));
  }
  const api=createCheckoutLiveApi({verify:async()=>({...claims,email:'participant@example.test'})});
  const response=await api(new Request('https://circ.local/api/checkout/live/config',
    {headers:{Authorization:'Bearer token'}}),{...env,LIVE_CHECKOUT_ENABLED:'false'});
  assert.ok(!Object.hasOwn(await response.json(),'checks'));
});

const windowEnv={...env,LIVE_PILOT_UNTIL:'2026-11-16T13:00:00Z'};
test('temporary pilot admits only the verified admin with acknowledgement, even after public opening',async()=>{
  const participant=fixture({identity:{...claims,sub:'participant',email:'participant@example.test'},date:'2026-11-16T12:00:00Z'});
  const config=await(await participant.call('/config',undefined,windowEnv)).json();
  assert.equal(config.enabled,false); assert.equal(config.publicOpen,false); assert.equal(config.pilotAvailable,false);
  assert.deepEqual(config.methods,[]);
  assert.equal((await participant.call('/orders',pilotOrder({}),windowEnv)).status,503);
  assert.equal(participant.registration(),null); assert.equal(participant.providerCalls(),0);
  const admin=fixture({date:'2026-11-16T12:00:00Z'});
  const q=await admin.preview(windowEnv);
  assert.equal(q.creationEnabled,true);
  assert.equal((await admin.call('/orders',{...pilotOrder(q),pilotAcknowledged:false},windowEnv)).status,403);
  assert.equal((await admin.call('/orders',pilotOrder(q),windowEnv)).status,201);
});

test('pilot expiration and invalid deadlines block new work while owners retain order reads',async()=>{
  const f=fixture({date:'2026-11-16T12:00:00Z'}); const q=await f.preview(windowEnv);
  assert.equal((await f.call('/orders',pilotOrder(q),windowEnv)).status,201);
  f.setDate(windowEnv.LIVE_PILOT_UNTIL);
  assert.equal((await f.call('/orders',pilotOrder(q),windowEnv)).status,503);
  const data=await(await f.call('/diagnostics',undefined,windowEnv)).json();
  assert.equal(data.liveCheckoutEnabled,false); assert.equal(data.privatePilot,true); assert.equal(data.pilotUntil,windowEnv.LIVE_PILOT_UNTIL);
  assert.equal((await f.call(`/orders/${ID}`,undefined,windowEnv)).status,200);
  assert.equal(f.providerCalls(),1);
  for(const deadline of ['',null,'tomorrow','2026-02-30T12:00:00Z']){
    const blocked=fixture(); const invalid={...env,LIVE_PILOT_UNTIL:deadline};
    const preview=await blocked.preview(invalid); assert.equal(preview.creationEnabled,false);
    assert.equal((await blocked.call('/orders',pilotOrder(preview),invalid)).status,503);
    assert.equal(blocked.providerCalls(),0); assert.equal(blocked.registration(),null);
  }
});

test('temporary authorization cannot create references at other legitimate server prices',async()=>{
  const deadline={...env,LIVE_PILOT_UNTIL:'2027-02-02T12:00:00Z'};
  const cases=[{date:'2027-02-01T12:00:00Z',selected:'external',amount:15000},
    {date:'2026-11-16T12:00:00Z',selected:'student',amount:6000,context:{profileName:'Pessoa Teste',
      student:{userId:'admin',eventId:'circ-2027',academicYear:'2026/2027',status:'approved',profileName:'Pessoa Teste'}}}];
  for(const {selected,amount,...options} of cases){
    const f=fixture(options); const q=await f.preview(deadline,selected);
    assert.equal(q.quote.amountCents,amount); assert.equal(q.creationEnabled,false);
    const response=await f.call('/orders',{...pilotOrder(q),selection:{...selection,profile:selected}},deadline);
    assert.equal(response.status,409); assert.equal((await response.json()).error,'live-scope-not-enabled');
    assert.equal(f.providerCalls(),0); assert.equal(f.registration(),null);
  }
});

test('public owner recovers its persisted order with checkout closed and no administrative privilege',async()=>{
 const f=fixture({identity:{sub:'participant',email:'participant@example.test',email_verified:true},date:'2026-11-15T12:00:00Z'});
 const q=await(await f.call('/quote',{selection})).json();
 assert.equal((await f.call('/orders',{id:ID,selection,stamp:q.stamp,billingStamp:q.billingStamp,method:'multibanco'})).status,201);
 assert.equal(f.registration().payment.orderId,ID);
 const r=await f.call('/primary-order',undefined,{...env,LIVE_CHECKOUT_ENABLED:'false'});
 assert.equal(r.status,200); assert.equal((await r.json()).order.id,ID); assert.equal(f.providerCalls(),1);
});

test('public billing must match the reviewed snapshot before any provider request',async()=>{
 const f=fixture({identity:{sub:'participant',email:'participant@example.test',email_verified:true},date:'2026-11-15T12:00:00Z'});
 const q=await(await f.call('/quote',{selection})).json(); f.profile().billingAddress='Alterada';
 const r=await f.call('/orders',{id:ID,selection,stamp:q.stamp,billingStamp:q.billingStamp,method:'multibanco'});
 assert.equal(r.status,409); assert.equal((await r.json()).error,'billing-preview-changed'); assert.equal(f.providerCalls(),0);
});

test('public activation requires callback and fiscal settings, not only the payment key',async()=>{
 const f=fixture({date:'2026-11-15T12:00:00Z'});
 for(const key of ['EUPAGO_LIVE_WEBHOOK_KEY','TOCONLINE_SESSION_KEY','TOCONLINE_OAUTH_CLIENT_SECRET']){
  const r=await f.call('/config',undefined,{...env,[key]:''}); const config=await r.json(); assert.equal(config.enabled,false); assert.deepEqual(config.methods,[]);
 }
});

test('a validated ULS attendee can obtain the existing catalogue rate in the public flow',async()=>{
 const uid='uls-attendee', nameKey='pessoa nome', mec='1234';
 const f=fixture({identity:{sub:uid,email:'participant@example.test',email_verified:true},date:'2026-11-15T12:00:00Z',context:{
  uls:{userId:uid,eventId:'circ-2027',status:'matched',method:'mec-name-match',mec,nameKey},
  claim:{userId:uid,eventId:'circ-2027',method:'mec-name-match',mec,nameKey},roster:{active:true,eventId:'circ-2027',nameKey},
 }});
 const selected={...selection,profile:'uls'};
 const response=await f.call('/quote',{selection:selected}); assert.equal(response.status,200);
 const q=await response.json(); assert.equal(q.quote.amountCents,5500);
 assert.equal((await f.call('/orders',{id:ID,selection:selected,stamp:q.stamp,billingStamp:q.billingStamp,method:'multibanco'})).status,201);
 assert.equal(f.payment().amountCents,5500); assert.equal(f.providerCalls(),1);
});

test('an ordinary owner cannot inspect another participant payment',async()=>{
 const f=fixture({identity:{sub:'participant',email:'participant@example.test',email_verified:true},date:'2026-11-15T12:00:00Z'});
 const q=await(await f.call('/quote',{selection})).json();
 await f.call('/orders',{id:ID,selection,stamp:q.stamp,billingStamp:q.billingStamp,method:'multibanco'});
 f.payment().userId='another-participant';
 assert.equal((await f.call(`/orders/${ID}`,undefined,{...env,LIVE_CHECKOUT_ENABLED:'false'})).status,404);
});

test('admin inspection offers fiscal resume only for a known authorization-blocked job',async()=>{
 for(const [errorCode,expected] of [['toconline-reauthorize-required',true],['toconline-background-session-missing',true],['toconline-live-outcome-unknown',false]]){
  const payment={id:ID,userId:'participant',registrationId:'circ-2027-participant',environment:'production',status:'paid',fiscalStatus:'pending_authorization',currency:'EUR',amountCents:5500,method:'multibanco'};
  const api=createCheckoutLiveApi({verify:async()=>claims,tokenProvider:async()=>'service-token',storeFactory:()=>({
   payment:async()=>({data:payment}),document:async()=>({data:{userId:'participant',registrationId:payment.registrationId,environment:'production',status:'pending_authorization',errorCode}}),
  })});
  const response=await api(new Request(`https://circ.local/api/checkout/live/orders/${ID}`,{headers:{Authorization:'Bearer admin-token'}}),{...env,LIVE_CHECKOUT_ENABLED:'false'});
  assert.equal(response.status,200);assert.equal((await response.json()).order.canResumeFiscal,expected);
 }
});

test('admin inspection offers an unstarted bank invoice only with its new claim protocol and no prior attempt',async()=>{
 for(const [mutate,expected] of [[()=>{},true],[j=>{delete j.issuanceProtocol;},false],[j=>{j.issuanceAttemptId=ID;},false],[j=>{j.status='issuing';},false],[j=>{j.providerDocumentId=900;},false]]){
  const payment={id:ID,eventId:'circ-2027',userId:'participant',registrationId:'circ-2027-participant',environment:'production',status:'paid',fiscalStatus:'pending',currency:'EUR',amountCents:9500,method:'bank_transfer',provider:'internal_bank_transfer'};
  const job={id:ID,eventId:'circ-2027',userId:payment.userId,registrationId:payment.registrationId,environment:'production',status:'pending',issuanceProtocol:'claimed-v1',provider:'toconline',type:'invoice_receipt',paymentMethod:'bank_transfer',amountCents:9500};
  mutate(job);
  const api=createCheckoutLiveApi({verify:async()=>claims,tokenProvider:async()=>'service-token',storeFactory:()=>({payment:async()=>({data:payment}),document:async()=>({data:job})})});
  const response=await api(new Request(`https://circ.local/api/checkout/live/orders/${ID}`,{headers:{Authorization:'Bearer admin-token'}}),{...env,LIVE_CHECKOUT_ENABLED:'false'});
  assert.equal(response.status,200);assert.equal((await response.json()).order.canResumeFiscal,expected);
 }
});
