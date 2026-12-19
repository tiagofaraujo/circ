import React, { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { normalizeVoucher, redeemCompanyVoucher } from '../auth/companyVouchers';
import { REGISTRATION_CAPACITY_ENABLED } from '../data/registration2027';
import { participantPhoneHelp } from '../auth/participantPhone';

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const stamp = value => /^[a-f0-9]{64}$/.test(value || '');
const knownMethods = ['multibanco', 'mbway', 'bank_transfer', 'stripe_card'];
const VOUCHER_METHOD = 'organization_voucher';
const methodNames = { multibanco: ['Multibanco', 'Multibanco'], mbway: ['MB WAY', 'MB WAY'], bank_transfer: ['Transferência bancária', 'Bank transfer'], stripe_card:['Cartões e carteiras digitais (Stripe)', 'Cards and digital wallets (Stripe)'] };
const stripeSession = value => /^cs_live_[A-Za-z0-9]{8,240}$/.test(value || '');
function stripeCheckoutUrl(order) {
  if (!stripeSession(order.stripe?.id) || order.stripe.id !== order.reference) return null;
  try {
    const url = new URL(order.stripe.url);
    return url.origin === 'https://checkout.stripe.com' && !url.username && !url.password && !url.search
      && [`/c/pay/${order.stripe.id}`, `/g/pay/${order.stripe.id}`, `/pay/${order.stripe.id}`].includes(url.pathname) ? url.href : null;
  } catch { return null; }
}
const normalizedPhone = value => String(value || '').replace(/[\s().-]/g, '').match(/^(?:(?:\+|00)?351)?(9\d{8})$/)?.[1] || '';
const canRetryOrder = order => order?.method === 'mbway' && ['expired', 'cancelled'].includes(order.status)
  && order.canRetry === true && order.historicalRegistration !== true && !order.replacementOrderId && !order.paidAt && !order.fiscalDocumentId;
const validDiscount = discount => Number.isSafeInteger(discount?.amountCents) && discount.amountCents > 0
  && Number.isSafeInteger(discount.value) && discount.value > 0
  && (discount.type === 'percentage' ? discount.value < 10000 : discount.type === 'fixed' && discount.value === discount.amountCents);
const sameDiscount = (left, right) => left?.type === right?.type && left?.value === right?.value
  && left?.amountCents === right?.amountCents && left?.scope === right?.scope;
const validOrganizerBenefit = benefit => Number.isSafeInteger(benefit?.amountCents) && benefit.amountCents > 0;
const voucherPayload = code => !code ? {} : /^CIRC27-D-/i.test(code) ? { discountCode: code } : { organizerCode: code };
const canUseCompanyVoucher = selection => selection.profile === 'external' && selection.congressMode === 'onsite'
  && !selection.morningCourse && !selection.afternoonCourse && selection.dinnerQuantity === 0;
function matchesVoucherQuote(quote, { discount, organizer, supplementary }) {
  if (!Number.isSafeInteger(quote?.amountCents) || quote.amountCents < 0 || quote.currency !== 'EUR'
    || (supplementary && quote.kind !== 'supplementary')) return false;
  if ((discount ? !validDiscount(quote.discount) : quote.discount != null)
    || (organizer ? !validOrganizerBenefit(quote.organizerBenefit) : quote.organizerBenefit != null)) return false;
  if (organizer && (quote.selection?.profile !== 'uls' || quote.selection?.congressMode !== 'onsite'
    || quote.selection?.morningCourse !== true || quote.selection?.afternoonCourse !== true
    || !Number.isSafeInteger(quote.selection?.dinnerQuantity) || quote.selection.dinnerQuantity < 1)) return false;
  return quote.amountCents > 0 || (discount && !supplementary && quote.kind === 'primary');
}
const retryConflicts = new Set(['registration-exists', 'replacement-required', 'idempotency-conflict', 'replacement-check-unavailable', 'replacement-not-closed']);
const rejectedBeforeCreation = new Set(['quote-changed', 'billing-preview-changed', 'billing-customer-unconfirmed', 'profile-incomplete', 'profile-phone-required',
  'sign-in-required', 'invalid-session', 'verified-email-required', 'registration-exists', 'registration-not-open', 'live-checkout-not-configured', 'live-scope-not-enabled', 'uls-not-verified', 'student-not-approved',
  'paid-registration-required', 'invalid-addition', 'course-already-owned', 'fiscal-pending', 'invalid-request', 'payment-method-unavailable', 'capacity-full', 'capacity-unavailable', 'capacity-review-required',
  'discount-voucher-invalid', 'discount-not-applicable', 'discount-voucher-changed', 'discount-voucher-uls-onsite',
  'organizer-voucher-invalid', 'organizer-voucher-uls-onsite', 'organizer-voucher-conflict']);
const billingIssueMessages = {
  'profile-name-required': ['Nome completo: preencha entre 5 e 200 caracteres.', 'Full name: enter 5 to 200 characters.'],
  'profile-phone-required': [participantPhoneHelp.pt, participantPhoneHelp.en],
  'profile-incomplete': ['Nome completo: preencha entre 5 e 200 caracteres.', 'Full name: enter 5 to 200 characters.'],
  'billing-name-required': ['Nome de faturação: indique até 180 caracteres; pode usar o nome do participante.', 'Billing name: enter up to 180 characters; you can use the participant name.'],
  'billing-tax-number-invalid': ['NIF: indique um número de contribuinte português válido com 9 algarismos.', 'Tax number: enter a valid nine-digit Portuguese tax number.'],
  'billing-tax-number-is-seller': ['NIF: use o número do adquirente, não o da organização.', 'Tax number: use the buyer tax number rather than the organiser tax number.'],
  'billing-address-required': ['Morada de faturação: preencha até 250 caracteres.', 'Billing address: enter up to 250 characters.'],
  'billing-postcode-invalid': ['Código postal: utilize o formato 0000-000.', 'Postcode: use the format 0000-000.'],
  'billing-city-required': ['Localidade de faturação: preencha até 100 caracteres.', 'Billing city: enter up to 100 characters.'],
  'billing-country-unmapped': ['País de faturação: selecione o seu país no Perfil e guarde os dados.', 'Billing country: select your country in Profile and save your details.'],
  'billing-foreign-tax-number-invalid': ['Identificação fiscal: use até 40 letras, números, espaços, pontos, barras ou hífenes; deixe vazio se não tiver.', 'Tax identifier: use up to 40 letters, numbers, spaces, dots, slashes or hyphens; leave blank if you do not have one.'],
  'billing-foreign-postcode-invalid': ['Código postal: use o formato do seu país, até 30 caracteres; deixe vazio se não se aplicar.', 'Postcode: use your country’s format, up to 30 characters; leave blank if not applicable.'],
  'billing-customer-fields-invalid': ['Reveja e guarde os dados de faturação no Perfil.', 'Review and save billing details in your Profile.'],
};
const capacityNames = { onsite:['Congresso presencial', 'Onsite congress'], morningCourse:['Curso da manhã', 'Morning course'], afternoonCourse:['Curso da tarde', 'Afternoon course'] };
const states = { pending: ['A aguardar pagamento', 'Awaiting payment'], creating: ['Pedido em processamento', 'Order processing'],
  creation_unknown: ['Pedido por confirmar', 'Order needs checking'], creation_failed: ['Criação recusada — contacte a organização', 'Creation rejected — contact the organisers'],
  paid: ['Pagamento confirmado', 'Payment confirmed'], review_required: ['Pagamento em conferência pela organização', 'Payment under organiser review'],
  refunded: ['Reembolso registado', 'Refund recorded'], cancelled: ['Pedido cancelado', 'Order cancelled'], expired: ['Pedido expirado', 'Request expired'] };
const messages = {
  'profile-phone-required': ['Guarde um número de telefone válido no Perfil antes de continuar.', 'Save a valid phone number in Profile before continuing.'],
  'invalid-session': ['A sessão expirou. Volte a iniciar sessão antes de continuar.', 'Your session expired. Sign in again before continuing.'],
  'verified-email-required': ['Confirme primeiro o email da sua conta.', 'Verify your account email first.'],
  'billing-customer-unconfirmed': ['Complete e guarde no Perfil os dados de faturação necessários para o país selecionado.', 'Complete and save the billing details required for your selected country in Profile.'],
  'profile-incomplete': ['Complete e guarde o seu nome no perfil.', 'Complete and save your name in your profile.'],
  'uls-not-verified': ['Valide primeiro a sua elegibilidade ULS Coimbra.', 'Verify ULS Coimbra eligibility first.'],
  'student-not-approved': ['Aguarde a aprovação da sua condição de estudante.', 'Wait for student eligibility approval.'],
  'registration-exists': ['Já existe uma inscrição nesta conta. Atualize a página para consultar o pagamento.', 'This account already has a registration. Refresh this page to view its payment.'],
  'registration-not-open': ['Os pagamentos abrem a 15 de novembro de 2026, às 00h00 de Lisboa.', 'Payments open on 15 November 2026 at 00:00 Lisbon time.'],
  'live-checkout-not-configured': ['Os pagamentos estão temporariamente indisponíveis. Tente mais tarde ou contacte a organização.', 'Payments are temporarily unavailable. Try later or contact the organisers.'],
  'course-already-owned': ['Um dos cursos já está incluído na inscrição. Atualize a página antes de preparar outra compra.', 'One of these courses is already included in your registration. Refresh the page before preparing another purchase.'],
  'paid-registration-required': ['A compra de complementos exige uma inscrição confirmada e paga.', 'Supplement purchases require a confirmed, paid registration.'],
  'fiscal-pending': ['O documento da compra anterior ainda está em processamento. Consulte esse pedido antes de criar outro.', 'The previous purchase document is still being processed. Check that order before creating another one.'],
  'payment-method-unavailable': ['Este meio de pagamento não está disponível. Atualize a página para consultar as opções atuais.', 'This payment method is unavailable. Refresh the page to see the current options.'],
  'replacement-check-unavailable': ['Não foi criado um novo pagamento. Não foi possível confirmar o encerramento do pedido anterior. Consulte o estado deste pedido antes de tentar novamente.', 'No new payment was created. Closure of the previous request could not be confirmed. Check this order status before trying again.'],
  'replacement-not-closed': ['Não foi criado um novo pagamento. O pedido anterior está em conferência; aguarde a organização antes de efetuar outro pagamento.', 'No new payment was created. The previous request is under review; wait for the organisers before making another payment.'],
  'capacity-full': ['A lotação da opção selecionada foi atingida. Atualize a lotação e escolha uma opção disponível.', 'The selected option is full. Refresh capacity and choose an available option.'],
  'capacity-unavailable': ['Não foi possível confirmar a lotação. Atualize a disponibilidade antes de preparar o pagamento.', 'Capacity could not be confirmed. Refresh availability before preparing payment.'],
  'capacity-review-required': ['Um pagamento recebido aguarda conferência da organização sobre a vaga. Não efetue outro pagamento.', 'A received payment awaits organiser review of its place. Do not make another payment.'],
  'discount-voucher-invalid': ['O código de desconto é inválido ou já não está disponível. Confira o código ou remova-o para continuar.', 'The discount code is invalid or no longer available. Check the code or remove it to continue.'],
  'discount-voucher-uls-onsite': ['Este voucher é exclusivo para o congresso presencial na categoria ULS Coimbra. Selecione ambas as opções e conclua a validação ULS.', 'This voucher is for onsite congress attendance in the ULS Coimbra category. Select both options and complete ULS verification.'],
  'discount-not-applicable': ['O desconto tem de caber no subtotal. Se houver um valor a pagar, o mínimo é 1 €.', 'The discount must fit within the subtotal. If there is an amount to pay, the minimum is €1.'],
  'discount-voucher-changed': ['O desconto desta nova tentativa tem de corresponder ao do pedido anterior. Contacte a organização para confirmar o código.', 'This attempt must use the discount from the previous order. Contact the organisers to check the code.'],
  'organizer-voucher-invalid': ['O voucher de organizador é inválido ou já não está disponível. Confira o código ou remova-o para continuar.', 'The organiser voucher is invalid or no longer available. Check the code or remove it to continue.'],
  'organizer-voucher-uls-onsite': ['Este voucher exige a categoria ULS Coimbra validada e a inscrição no congresso presencial.', 'This voucher requires a verified ULS Coimbra category and onsite congress registration.'],
  'organizer-voucher-conflict': ['Use apenas um voucher neste pedido. Numa nova tentativa de pagamento, mantém-se o voucher do pedido anterior.', 'Use one voucher for this order. A retry keeps the original order’s voucher.'],
  'company/invalid-code': ['O voucher é inválido, foi cancelado ou já foi utilizado.', 'The voucher is invalid, cancelled or already used.'],
  'company/selection': ['Para usar este voucher, escolha Congresso presencial como congressista externo e retire os cursos e o jantar.', 'To use this voucher, choose onsite congress as an external attendee and remove the courses and dinner.'],
  'company/closed': ['A utilização deste voucher ainda não está disponível.', 'This voucher cannot be used yet.'],
  'company/registration-not-open': ['A inscrição com voucher ainda não está aberta.', 'Voucher registration is not open yet.'],
  'company/existing': ['Já existe uma inscrição nesta conta.', 'This account already has a registration.'],
  'company/profile': ['Guarde o nome completo no perfil antes de confirmar a inscrição.', 'Save your full name in your profile before confirming registration.'],
  'company/auth': ['Inicie sessão com o seu email verificado.', 'Sign in with your verified email account.'],
  'company/capacity-full': ['O congresso presencial está esgotado.', 'The onsite congress is fully booked.'],
};

export default function PublicLiveCheckout({ user, selection, eligible, registration = null, kind = 'primary', en = false, onVoucherQuote, onLock = () => {}, onNewPurchase = () => {}, onCapacityRefresh = () => {} }) {
  const supplementary = kind === 'supplementary';
  const key = supplementary ? `circ-production-supplementary-order:${user.uid}` : `circ-production-order:${user.uid}`;
  const path = name => supplementary ? `/supplementary/${name}` : `/${name}`;
  const [id, setId] = useState('');
  const [order, setOrder] = useState(null);
  const [preview, setPreview] = useState(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [recoveryBlocked, setRecoveryBlocked] = useState(false);
  const [historicalWaiting, setHistoricalWaiting] = useState(false);
  const [retry, setRetry] = useState(null);
  const retrySource = retry?.id || '';
  const [methods, setMethods] = useState([]);
  const [method, setMethod] = useState('multibanco');
  const [phone, setPhone] = useState('');
  const [discountInput, setDiscountInput] = useState('');
  const [appliedCode, setAppliedCode] = useState(null);
  const [voucherPrice, setVoucherPrice] = useState(null);
  const [companyConfirmed, setCompanyConfirmed] = useState(null);
  const discountHelpId = useId();
  const [configBusy, setConfigBusy] = useState(true);
  const [configFailed, setConfigFailed] = useState(false);
  const [scheduledOpening, setScheduledOpening] = useState(false);
  const [billing, setBilling] = useState({ status:'loading', issues:[] });
  const billingRead = useRef(0), billingGate = useRef(false);
  const capacityPaidOrder = useRef('');
  const [copyMessage, setCopyMessage] = useState('');
  const [bankNote, setBankNote] = useState('');
  const [bankDeclared, setBankDeclared] = useState(false);
  const [bankReportNeedsRefresh, setBankReportNeedsRefresh] = useState(false);
  const bankReport = useRef(null);
  const currentSelection = useRef('');
  const working = useRef(false);
  const active = useRef(true);
  const abort = useRef(null);
  const t = (pt, english) => en ? english : pt;
  const money = cents => new Intl.NumberFormat(en ? 'en-IE' : 'pt-PT', { style: 'currency', currency: 'EUR' }).format(cents / 100);
  const discountLabel = discount => {
    const label = t('Desconto da organização', 'Organiser discount');
    if (discount.type !== 'percentage') return label;
    const percent = new Intl.NumberFormat(en ? 'en-IE' : 'pt-PT', { style: 'percent', maximumFractionDigits: 2 });
    return `${label} (${percent.format(discount.value / 10000)})`;
  };
  const selectionKey = JSON.stringify(selection);
  const phoneValue = normalizedPhone(phone);
  const showDiscount = !supplementary && !retrySource && ['onsite', 'virtual'].includes(selection.congressMode);
  const enteredCode = showDiscount ? discountInput.trim() : '';
  const { discountCode, organizerCode } = voucherPayload(enteredCode);
  const paymentKey = `${selectionKey}:${method}:${method === 'mbway' ? phoneValue : ''}:${enteredCode}:${retrySource}`;
  const paymentReady = methods.includes(method) && (method !== 'mbway' || Boolean(phoneValue));
  const hasPaymentMethods = methods.length > 0;
  const creationBlocked = !supplementary && Boolean(registration) && !retrySource;
  const billingReady = billing.status === 'ready';
  const reviewedQuote = preview?.paymentKey === paymentKey ? preview : null;
  const canPriceVoucher = showDiscount && eligible && !configBusy && (hasPaymentMethods || Boolean(organizerCode))
    && !id && !creationBlocked && !recoveryBlocked && !companyConfirmed;
  const activePrice = canPriceVoucher && appliedCode?.code === enteredCode && voucherPrice?.attempt === appliedCode
    && voucherPrice.selectionKey === selectionKey ? voucherPrice : null;
  const companyQuote = activePrice?.quote?.kind === 'company-voucher' ? activePrice.quote : null;
  const canReview = (!organizerCode || activePrice?.quote?.organizerBenefit) && !companyQuote
    && (paymentReady || (Boolean(enteredCode || retry?.discount || retry?.organizerBenefit) && hasPaymentMethods));
  const pricedQuote = order || companyConfirmed || reviewedQuote?.quote || activePrice?.quote;
  const currentVoucherQuote = pricedQuote && (pricedQuote.discount || pricedQuote.organizerBenefit || pricedQuote.companyVoucher)
    ? pricedQuote : null;
  const voucherOnly = currentVoucherQuote?.amountCents === 0;
  currentSelection.current = paymentKey;

  async function request(path, body, signal, existingToken) {
    const requestSignal = signal === null ? undefined : signal || abort.current?.signal;
    const token = existingToken || await user.getIdToken();
    const response = await fetch(`/api/checkout/live${path}`, { method: body === undefined ? 'GET' : 'POST', cache: 'no-store', signal: requestSignal,
      headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const result = await response.json();
    if (!response.ok) throw Object.assign(new Error('request-failed'), { code: result.error, status: response.status, order: result.order, issues:result.issues, unavailable:result.unavailable });
    return result;
  }
  async function readVoucherPrice(code, signal) {
    const offered = voucherPayload(code);
    if (offered.organizerCode) {
      const normalized = normalizeVoucher(code);
      try {
        const { companyVoucher: coverage } = await request('/company-voucher/quote', { code: normalized }, signal);
        if (!Number.isSafeInteger(coverage?.amountCents) || coverage.amountCents <= 0 || coverage.currency !== 'EUR') {
          throw new Error('invalid-voucher-quote');
        }
        if (!canUseCompanyVoucher(selection)) throw new Error('company/selection');
        return { kind: 'company-voucher', currency: 'EUR', amountCents: 0, companyVoucher: coverage };
      } catch (issue) {
        if (issue.status !== 404 || issue.code !== 'company/not-found') throw issue;
      }
    }
    const { quote } = await request('/quote', { selection, ...offered, priceOnly: true }, signal);
    if (!matchesVoucherQuote(quote, { discount: Boolean(offered.discountCode), organizer: Boolean(offered.organizerCode) })) {
      throw new Error('invalid-voucher-quote');
    }
    return quote;
  }
  async function readBilling(signal = abort.current?.signal) {
    const read = ++billingRead.current;
    billingGate.current = false; setBilling({ status:'loading', issues:[] }); setPreview(null); setConfirmed(false);
    try {
      const result = await request('/billing-readiness', undefined, signal);
      if (typeof result.ready !== 'boolean' || !Array.isArray(result.issues)
        || result.issues.some(issue => typeof issue !== 'string') || (result.ready && result.issues.length)) throw new Error('invalid-billing-readiness');
      if (active.current && !signal?.aborted && read === billingRead.current) {
        billingGate.current = result.ready;
        setBilling({ status:result.ready ? 'ready' : 'incomplete', issues:[...new Set(result.issues)] });
      }
    } catch (issue) {
      if (active.current && !signal?.aborted && read === billingRead.current) setBilling({ status:'error', issues:[], code:issue.code });
    }
  }
  function preparationError(issue) {
    if (['billing-customer-unconfirmed', 'profile-incomplete'].includes(issue.code)) {
      billingGate.current = false;
      setBilling({ status:'incomplete', issues:Array.isArray(issue.issues) && issue.issues.every(code => typeof code === 'string') && issue.issues.length
        ? [...new Set(issue.issues)] : [issue.code === 'profile-incomplete' ? 'profile-incomplete' : 'billing-customer-fields-invalid'] });
    }
    if (['capacity-full', 'capacity-unavailable', 'capacity-review-required'].includes(issue.code)) {
      refreshCapacity();
    }
  }
  function refreshCapacity() {
    try { Promise.resolve(onCapacityRefresh()).catch(() => {}); } catch { /* A refresh cannot alter the payment result. */ }
  }
  function preparationMessage(issue, fallback) {
    const message = messages[issue.code]?.[en ? 1 : 0] || fallback;
    const unavailable = Array.isArray(issue.unavailable) ? [...new Set(issue.unavailable)].filter(key => capacityNames[key]) : [];
    return unavailable.length ? `${message} ${unavailable.map(key => capacityNames[key][en ? 1 : 0]).join(' · ')}.` : message;
  }
  function validateOrder(value, expectedId = null) {
    const voucherOrder = value?.method === VOUCHER_METHOD;
    if (!value || !UUID.test(value.id || '') || value.currency !== 'EUR' || !Number.isSafeInteger(value.amountCents)
      || (expectedId && value.id !== expectedId) || (value.kind && value.kind !== kind)
      || (supplementary && value.kind !== 'supplementary')
      || (voucherOrder ? supplementary || value.status !== 'paid' || value.amountCents !== 0 || !validDiscount(value.discount)
        : value.amountCents <= 0 || !knownMethods.includes(value.method))
      || (value.discount != null && (supplementary || !validDiscount(value.discount)))
      || (value.organizerBenefit != null && (supplementary || value.discount != null || !validOrganizerBenefit(value.organizerBenefit)))
      || (value.replacementOrderId && (!UUID.test(value.replacementOrderId) || value.replacementOrderId === value.id))) throw new Error('invalid-order');
  }
  function acceptOrder(value, expectedId = null) {
    validateOrder(value, expectedId);
    if (value.historicalRegistration === true) throw new Error('historical-order');
    setOrder(value); setId(value.id); setRetry(null); setDiscountInput(''); setAppliedCode(null); onLock(true);
    try { localStorage.setItem(key, value.id); } catch { /* An existing server order remains recoverable. */ }
    if (value.status === 'paid' && capacityPaidOrder.current !== value.id) {
      capacityPaidOrder.current = value.id; refreshCapacity();
    }
  }
  async function resolveExistingOrder(value, expectedId = null, signal) {
    const seen = new Set();
    for (let count = 0; count < 10; count += 1) {
      validateOrder(value, expectedId);
      if (value.historicalRegistration === true || !value.replacementOrderId) return value;
      if (seen.has(value.id)) throw new Error('invalid-order');
      seen.add(value.id); expectedId = value.replacementOrderId;
      value = (await request(`/orders/${expectedId}`, undefined, signal)).order;
    }
    throw new Error('order-history-needs-review');
  }
  async function resolveActiveOrder(value, expectedId = null, signal) {
    const existing = await resolveExistingOrder(value, expectedId, signal);
    if (existing.historicalRegistration !== true) return existing;
    try {
      const result = await request(supplementary ? '/supplementary-order' : '/primary-order', undefined, signal);
      const current = await resolveExistingOrder(result.order, null, signal);
      if (current.historicalRegistration === true) throw new Error('historical-canonical-order');
      return current;
    } catch (issue) {
      if (issue.status !== 404 || issue.code !== 'not-found') throw issue;
      if (!active.current || signal?.aborted) return null;
      // Only this explicit server marker, followed by an empty canonical
      // lookup, permits abandoning a saved UUID. An ordinary 404 never does.
      const saved = localStorage.getItem(key);
      if (saved && saved !== existing.id) throw new Error('saved-order-changed');
      if (saved === existing.id) localStorage.removeItem(key);
      setId(''); setOrder(null); setRetry(null); setPreview(null); setConfirmed(false); setPhone('');
      setHistoricalWaiting(Boolean(registration)); setRecoveryBlocked(Boolean(registration)); onLock(Boolean(registration));
      return null;
    }
  }
  useEffect(() => {
    active.current = true;
    const controller = new AbortController(); abort.current = controller;
    let openingRefresh;
    async function configuration() {
      setConfigBusy(true); setConfigFailed(false);
      try {
        const result = await request('/config', undefined, controller.signal);
        if (typeof result.enabled !== 'boolean' || !Array.isArray(result.methods)
          || result.environment !== 'production') throw new Error('invalid-config');
        if (active.current && !controller.signal.aborted) {
          const opensAt = Date.parse(result.registrationOpenAt || '');
          const waiting = Number.isFinite(opensAt) && opensAt > Date.now();
          setScheduledOpening(waiting);
          const available = result.enabled ? knownMethods.filter(value => result.methods.includes(value)) : [];
          setMethods(available); setMethod(current => available.includes(current) ? current : available[0] || '');
          if (waiting) openingRefresh = window.setTimeout(configuration, Math.min(opensAt - Date.now() + 25, 2147483647));
        }
      } catch {
        if (active.current && !controller.signal.aborted) { setMethods([]); setConfigFailed(true); }
      } finally { if (active.current && !controller.signal.aborted) setConfigBusy(false); }
    }
    async function recover() {
      setBusy(true); setError(''); setRecoveryBlocked(false); setHistoricalWaiting(false);
      try {
        let saved = '';
        // A retained UUID may be a new attempt whose response was lost while
        // the registration subscription still contains its predecessor.
        try { saved = localStorage.getItem(key) || ''; } catch {}
        saved = saved || (supplementary ? '' : registration?.payment?.orderId || '');
        if (saved && !UUID.test(saved)) throw new Error('invalid-order');
        if (saved || registration || supplementary) {
          const result = await request(saved ? `/orders/${saved}` : supplementary ? '/supplementary-order' : '/primary-order', undefined, controller.signal);
          const recovered = await resolveActiveOrder(result.order, saved || null, controller.signal);
          if (active.current && !controller.signal.aborted && recovered) acceptOrder(recovered);
        } else if (active.current && !controller.signal.aborted) onLock(false);
      } catch (issue) {
        if (supplementary && issue.status === 404 && issue.code === 'not-found') {
          // A browser may retain a completed slot after the server has released
          // it. Only a missing slot without a saved UUID permits a new review.
          let saved = '';
          try { saved = localStorage.getItem(key) || ''; } catch {}
          if (!saved) return;
        }
        if (active.current && !controller.signal.aborted) { setRecoveryBlocked(true); onLock(true); setError(t('Não foi possível recuperar o pedido existente. Não gere outro pagamento; contacte a organização.', 'The existing order could not be recovered. Do not generate another payment; contact the organisers.')); }
      } finally { if (active.current && !controller.signal.aborted) setBusy(false); }
    }
    recover();
    configuration();
    readBilling(controller.signal);
    return () => { active.current = false; controller.abort(); window.clearTimeout(openingRefresh); };
    // Recover again when the subscription points to a different active order.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, registration?.id, registration?.payment?.orderId]);
  useEffect(() => {
    const refreshBilling = () => { if (!id && !working.current) readBilling(); };
    const becameVisible = () => { if (document.visibilityState === 'visible') refreshBilling(); };
    window.addEventListener('focus', refreshBilling);
    document.addEventListener('visibilitychange', becameVisible);
    return () => { window.removeEventListener('focus', refreshBilling); document.removeEventListener('visibilitychange', becameVisible); };
    // Returning from Profile always requires a fresh billing review.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, id]);
  useEffect(() => { setPreview(null); setConfirmed(false); }, [paymentKey]);
  useEffect(() => {
    if (!canPriceVoucher || !appliedCode || appliedCode.code !== enteredCode
      || (voucherPrice?.attempt === appliedCode && voucherPrice.selectionKey === selectionKey)) return undefined;
    const controller = new AbortController();
    readVoucherPrice(appliedCode.code, controller.signal).then(quote => {
      if (!controller.signal.aborted) setVoucherPrice({ attempt: appliedCode, selectionKey, quote });
    }).catch(issue => {
      if (!controller.signal.aborted) setVoucherPrice({ attempt: appliedCode, selectionKey, error: issue });
    });
    return () => controller.abort();
    // Changes to the serialized selection are the only relevant selection changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canPriceVoucher, enteredCode, appliedCode, selectionKey, user, voucherPrice]);
  useEffect(() => {
    onVoucherQuote?.(currentVoucherQuote);
  }, [onVoucherQuote, currentVoucherQuote]);

  async function recoverSupplement(value) {
    setRecoveryBlocked(true); onLock(true); setPreview(null); setConfirmed(false);
    try {
      const existing = value || (await request('/supplementary-order')).order;
      if (active.current) { acceptOrder(existing); setRecoveryBlocked(false); }
    } catch {
      if (active.current) setError(t('Já existe um pedido de complementos. Atualize a página para o recuperar; não gere outro pagamento.', 'A supplement order already exists. Refresh this page to recover it; do not generate another payment.'));
    }
  }

  async function review() {
    if (working.current || busy || configBusy || id || creationBlocked || recoveryBlocked || !eligible || !canReview || !billingGate.current) return;
    working.current = true; setBusy(true); setError(''); setPreview(null); setConfirmed(false);
    try {
      const result = await request(path('quote'), { selection, ...voucherPayload(enteredCode),
        ...(!supplementary && retrySource ? { replacesOrderId: retrySource } : {}) });
      if (!stamp(result.stamp) || !stamp(result.billingStamp) || !result.billing
        || !matchesVoucherQuote(result.quote, { discount: Boolean(discountCode || retry?.discount),
          organizer: Boolean(organizerCode || retry?.organizerBenefit), supplementary })) throw new Error('invalid-preview');
      const discount = result.quote.discount;
      if (retry?.discount && (retry.discount.type !== discount.type || retry.discount.value !== discount.value)) throw new Error('retry-discount-changed');
      if (active.current && currentSelection.current === paymentKey) {
        setPreview({ ...result, paymentKey });
        if (enteredCode && appliedCode?.code !== enteredCode) {
          const attempt = { code: enteredCode };
          setAppliedCode(attempt);
          setVoucherPrice({ attempt, selectionKey, quote: result.quote });
        }
      }
    } catch (issue) {
      if (!active.current || currentSelection.current !== paymentKey) return;
      preparationError(issue);
      if (supplementary && issue.code === 'supplementary-order-exists') await recoverSupplement(issue.order);
      else setError(preparationMessage(issue, t('Não foi possível preparar o pagamento. Atualize a página ou contacte a organização.', 'Could not prepare payment. Refresh the page or contact the organisers.')));
    }
    finally { working.current = false; if (active.current) setBusy(false); }
  }
  async function create() {
    if (working.current || busy || configBusy || id || creationBlocked || recoveryBlocked || !eligible || !(voucherOnly || paymentReady) || !billingGate.current || !confirmed || !reviewedQuote) return;
    const orderMethod = voucherOnly ? VOUCHER_METHOD : method;
    working.current = true; setBusy(true); setError(''); onLock(true);
    let orderId = '', sent = false;
    try {
      const token = await user.getIdToken();
      if (!active.current) return;
      if (currentSelection.current !== paymentKey) throw new Error('selection-changed');
      orderId = crypto.randomUUID();
      if (!UUID.test(orderId) || orderId === retrySource) throw new Error('invalid-new-order');
      localStorage.setItem(key, orderId);
      if (!UUID.test(orderId) || localStorage.getItem(key) !== orderId) throw new Error('storage-unavailable');
      setId(orderId); sent = true;
      // A newly saved registration can update the parent subscription while
      // this request is running. It must not abort the payment creation response.
      const result = await request(path('orders'), { id: orderId, selection, stamp: reviewedQuote.stamp, billingStamp: reviewedQuote.billingStamp, method: orderMethod,
        ...(orderMethod === 'mbway' ? { phone: phoneValue } : {}), ...(retrySource ? { replacesOrderId:retrySource } : {}),
        ...voucherPayload(enteredCode) }, null, token);
      if (result.order?.method !== orderMethod || !sameDiscount(reviewedQuote.quote.discount, result.order.discount)
        || reviewedQuote.quote.organizerBenefit?.amountCents !== result.order.organizerBenefit?.amountCents
        || ((reviewedQuote.quote.discount || reviewedQuote.quote.organizerBenefit) && reviewedQuote.quote.amountCents !== result.order.amountCents)) throw new Error('invalid-order');
      if (active.current) { acceptOrder(result.order, orderId); setPhone(''); }
    } catch (issue) {
      if (!active.current) return;
      preparationError(issue);
      if (issue.code === 'historical-order' && issue.order?.historicalRegistration === true) {
        setPreview(null); setConfirmed(false);
        try {
          const current = await resolveActiveOrder(issue.order, orderId);
          if (active.current && current) { acceptOrder(current); setRecoveryBlocked(false); }
        } catch { if (active.current) { setRecoveryBlocked(true); setError(t('Não foi possível recuperar a inscrição atual. Não crie outro pagamento; atualize a página ou contacte a organização.', 'The current registration could not be recovered. Do not create another payment; refresh the page or contact the organisers.')); } }
      } else if (retrySource && retryConflicts.has(issue.code)) {
        // These server refusals occur before provider creation. Recover the
        // predecessor/current attempt without creating another payment.
        const source = retrySource;
        setRecoveryBlocked(true); setPreview(null); setConfirmed(false); setOrder(null); setId(source);
        try { localStorage.setItem(key, source); } catch {}
        try {
          let predecessor;
          try { validateOrder(issue.order, source); predecessor = issue.order; }
          catch { predecessor = (await request(`/orders/${source}`)).order; }
          const current = await resolveExistingOrder(predecessor, source);
          if (canRetryOrder(current)) throw new Error('retry-conflict-unresolved');
          if (active.current) { acceptOrder(current); setRecoveryBlocked(false); setError(messages[issue.code]?.[en ? 1 : 0] || ''); }
        } catch { if (active.current) setError(t('O pedido foi alterado entretanto. Consulte o estado deste pedido antes de criar outro pagamento.', 'The order has changed. Check this order status before creating another payment.')); }
      } else if (supplementary && issue.code === 'supplementary-order-exists') {
        // The server refused creation before contacting the provider. Recover
        // its existing slot instead of displaying a second payable reference.
        if (orderId) try { localStorage.removeItem(key); } catch {}
        setId(''); await recoverSupplement(issue.order);
      } else if (!sent || rejectedBeforeCreation.has(issue.code)) {
        if (orderId) try { localStorage.removeItem(key); } catch {}
        setId(''); onLock(false); setPreview(null); setConfirmed(false);
        setError(preparationMessage(issue, voucherOnly
          ? t('A inscrição não foi confirmada. Reveja o desconto antes de continuar.', 'Registration was not confirmed. Review the discount before continuing.')
          : t('O pagamento não foi criado. Reveja os dados antes de continuar.', 'Payment was not created. Review your details before continuing.')));
      } else setError(voucherOnly
        ? t('O pedido pode já existir. Consulte o estado da inscrição abaixo antes de tentar novamente.', 'The order may already exist. Check the registration status below before trying again.')
        : t('O pedido pode já existir. Consulte o estado abaixo e não gere outro pagamento.', 'The order may already exist. Check its status below and do not generate another payment.'));
    } finally { working.current = false; if (active.current) setBusy(false); }
  }
  async function refresh(silent = false) {
    if (working.current || !UUID.test(id)) return;
    working.current = true; if (!silent) { setBusy(true); setError(''); }
    try {
      const result = await request(`/orders/${id}`);
      const current = await resolveActiveOrder(result.order, id);
      if (active.current) { if (current) { acceptOrder(current); setRecoveryBlocked(false); } setError(''); setBankReportNeedsRefresh(false); bankReport.current = null; }
    }
    catch { if (active.current) setError(t('Não foi possível atualizar o estado. Mantenha este pedido e contacte a organização.', 'Could not refresh status. Keep this order and contact the organisers.')); }
    finally { working.current = false; if (active.current && !silent) setBusy(false); }
  }
  useEffect(() => {
    if (!id || !order || ['expired', 'cancelled', 'refunded', 'creation_failed'].includes(order.status)
      || (order.status === 'paid' && (order.fiscalStatus === 'issued' || order.method === VOUCHER_METHOD))) return undefined;
    const timer = setInterval(() => refresh(true), 5000);
    return () => clearInterval(timer);
    // Polling reads the existing order only; it never creates payments.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, order?.status, order?.fiscalStatus, order?.method]);

  function newPurchase() {
    if (!supplementary || order?.status !== 'paid' || order.fiscalStatus !== 'issued' || order.capacityStatus === 'review_required' || working.current) return;
    try { localStorage.removeItem(key); } catch { setError(t('Não foi possível preparar outra compra neste navegador.', 'Could not prepare another purchase in this browser.')); return; }
    setId(''); setOrder(null); setPreview(null); setConfirmed(false); setRecoveryBlocked(false); setError('');
    setPhone(''); setBankNote(''); setBankDeclared(false); setCopyMessage(''); setBankReportNeedsRefresh(false); bankReport.current = null;
    onLock(false); onNewPurchase();
  }
  async function reconcileMbway() {
    if (working.current || busy || order?.method !== 'mbway' || !['pending', 'creation_unknown'].includes(order.status) || !order.reference) return;
    working.current = true; setBusy(true); setError('');
    try {
      const result = await request(`/orders/${order.id}/mbway-reconcile`, {});
      const current = await resolveExistingOrder(result.order, order.id);
      if (active.current) { acceptOrder(current); setRecoveryBlocked(false); }
    } catch { if (active.current) setError(t('Não foi possível confirmar o estado do pedido MB WAY. Mantenha este pedido e consulte novamente ou contacte a organização; não envie outro pagamento.', 'The MB WAY request status could not be confirmed. Keep this order and check again or contact the organisers; do not send another payment.')); }
    finally { working.current = false; if (active.current) setBusy(false); }
  }
  async function reconcileStripe() {
    if (working.current || busy || order?.method !== 'stripe_card' || !['pending', 'creating', 'creation_unknown'].includes(order.status)) return;
    working.current = true; setBusy(true); setError('');
    try {
      const result = await request(`/orders/${order.id}/stripe-reconcile`, {});
      const current = await resolveActiveOrder(result.order, order.id);
      if (active.current && current) { acceptOrder(current); setRecoveryBlocked(false); }
    } catch { if (active.current) setError(t('Não foi possível consultar este pagamento na Stripe. Mantenha o pedido e tente consultar novamente ou contacte a organização; não crie outro pagamento.', 'This Stripe payment could not be checked. Keep this order and check again or contact the organisers; do not create another payment.')); }
    finally { working.current = false; if (active.current) setBusy(false); }
  }
  function prepareRetry() {
    if (working.current || busy || !canRetryOrder(order)) return;
    const source = order.id;
    try { localStorage.removeItem(key); } catch { setError(t('Não foi possível preparar outra tentativa neste navegador.', 'Could not prepare another attempt in this browser.')); return; }
    setRetry({ id: source, discount: order.discount, organizerBenefit: order.organizerBenefit }); setId(''); setOrder(null); setPreview(null); setConfirmed(false); setRecoveryBlocked(false); setError(''); setPhone('');
    setMethod(methods.includes('mbway') ? 'mbway' : methods[0] || '');
    onLock(false);
  }
  function changeDiscountCode(value) {
    setDiscountInput(value); setAppliedCode(null); setVoucherPrice(null); setPreview(null); setConfirmed(false); setError('');
  }
  async function confirmCompanyRegistration() {
    if (!companyQuote || !canUseCompanyVoucher(selection) || working.current || busy || !eligible) return;
    working.current = true; setBusy(true); setError(''); onLock(true);
    try {
      await redeemCompanyVoucher(enteredCode, user);
      if (active.current) { setCompanyConfirmed(companyQuote); refreshCapacity(); }
    } catch (issue) {
      if (active.current) {
        onLock(false);
        setError(messages[issue.code || issue.message]?.[en ? 1 : 0]
          || t('Não foi possível confirmar a inscrição. Tente novamente com o mesmo código.', 'Registration could not be confirmed. Try again with the same code.'));
      }
    } finally {
      working.current = false;
      if (active.current) setBusy(false);
    }
  }
  const customer = reviewedQuote?.billing;
  const voucherOrder = order?.method === VOUCHER_METHOD;
  const currentMethod = order?.method || method;
  const methodLabel = methodNames[currentMethod]?.[en ? 1 : 0] || t('Pagamento', 'Payment');
  const bank = order?.method === 'bank_transfer' ? order.bankTransfer : null;
  const bankPending = bank && ['pending', 'review_required'].includes(order.status);
  const canReportBankTransfer = bankPending && ['awaiting_transfer', 'rejected'].includes(bank.status);
  const stripe = order?.method === 'stripe_card' ? order.stripe : null;
  const stripeOpen = order?.method === 'stripe_card' && order.status === 'pending' && stripe?.status === 'open' && stripe.paymentStatus === 'unpaid' && !order.paidAt;
  const checkoutUrl = stripeOpen ? stripeCheckoutUrl(order) : null;
  const stripeDeadline = Number.isSafeInteger(stripe?.expiresAt) && stripe.expiresAt > 0 ? new Date(stripe.expiresAt * 1000) : null;

  async function copyPaymentText(value, name) {
    setCopyMessage('');
    try { await navigator.clipboard.writeText(value); if (active.current) setCopyMessage(name === 'iban' ? t('IBAN copiado.', 'IBAN copied.') : t('Referência copiada.', 'Reference copied.')); }
    catch { if (active.current) setCopyMessage(t('Não foi possível copiar automaticamente. Selecione e copie o texto apresentado.', 'Could not copy automatically. Select and copy the displayed text.')); }
  }
  async function reportBankTransfer(event) {
    event.preventDefault();
    if (working.current || busy || bankReportNeedsRefresh || !bankDeclared || !canReportBankTransfer
      || !Number.isSafeInteger(bank.revision) || bank.revision < 0 || bankNote.length > 500) return;
    working.current = true; setBusy(true); setError('');
    try {
      const slot = `${order.id}:${bank.revision}`;
      if (bankReport.current?.slot !== slot) bankReport.current = { slot, id: crypto.randomUUID() };
      const result = await request(`/orders/${order.id}/bank-transfer-report`, { id: bankReport.current.id, expectedRevision: bank.revision, note: bankNote.trim() });
      if (active.current) { acceptOrder(result.order, order.id); setBankDeclared(false); }
    } catch { if (active.current) { setBankReportNeedsRefresh(true); setError(t('Não foi possível confirmar a comunicação. Atualize o estado deste pedido antes de voltar a comunicar a transferência.', 'The transfer report could not be confirmed. Refresh this order before reporting the transfer again.')); } }
    finally { working.current = false; if (active.current) setBusy(false); }
  }
  return <section className="registration-checkout" aria-label={supplementary ? t('Pagamento do complemento', 'Supplement payment') : t('Pagamento da inscrição', 'Registration payment')} aria-busy={busy}>
    {order && <div className={`registration-payment-status ${order.status === 'paid' && order.capacityStatus !== 'review_required' ? 'is-confirmed' : 'is-waiting'}`} role="status" aria-live="polite" aria-atomic="true">
      <strong>{voucherOrder && order.capacityStatus !== 'review_required' ? t('Inscrição confirmada com desconto.', 'Registration confirmed with a discount.')
        : states[order.status]?.[en ? 1 : 0] || t('Estado em conferência', 'Status under review')}</strong>
      {order.status === 'pending' && <p>{supplementary
        ? t('Esta compra adicional ainda aguarda pagamento. A sua inscrição original mantém-se confirmada. Se já pagou, aguarde a atualização automática.', 'This additional purchase is awaiting payment. Your original registration remains confirmed. If you have paid, wait for the automatic update.')
        : t('A inscrição ainda não está confirmada. Se já pagou, aguarde a confirmação: esta página atualiza automaticamente.', 'Your registration is not yet confirmed. If you have paid, wait for confirmation: this page updates automatically.')}</p>}
      {order.status === 'paid' && <p>{t('Não é necessário repetir este pagamento.', 'You do not need to repeat this payment.')}</p>}
    </div>}
    <h3>{voucherOnly || voucherOrder || companyConfirmed ? t('Confirmação da inscrição', 'Registration confirmation')
      : id ? `${t('Pagamento', 'Payment')} · ${methodLabel}` : t('Pagamento', 'Payment')}</h3>
    {!voucherOnly && !voucherOrder && !companyConfirmed && <p>{t('Beneficiário', 'Payee')}: Associação Hemisfério Disciplinado</p>}
    {historicalWaiting && <p role="status">{t('A inscrição anterior foi arquivada. Aguarde a atualização da inscrição antes de continuar; os pagamentos e documentos anteriores foram preservados.', 'The previous registration was archived. Wait for the registration update before continuing; earlier payments and documents were preserved.')}</p>}
    {!id && !creationBlocked && !companyConfirmed && <>
      {showDiscount && <details className="registration-discount">
        <summary>{t('Tem um voucher?', 'Have a voucher?')}</summary>
        <form onSubmit={event => { event.preventDefault(); if (enteredCode && canPriceVoucher && !busy && !activePrice?.quote) {
          setAppliedCode({ code: enteredCode }); setError('');
        } }}>
          <label className="registration-discount__code">{t('Código do voucher', 'Voucher code')}
            <input type="text" value={discountInput} maxLength={80} autoComplete="off" autoCapitalize="off" spellCheck={false}
              aria-describedby={discountHelpId} disabled={busy || recoveryBlocked} onChange={event => changeDiscountCode(event.target.value)} />
          </label>
          <small id={discountHelpId}>{t('Introduza o código para atualizar o total.', 'Enter your code to update the total.')}</small>
          {enteredCode && <>
            <button type="submit" disabled={!canPriceVoucher || busy || Boolean(activePrice?.quote)}>{t('Aplicar voucher', 'Apply voucher')}</button>
            {' '}
            <button type="button" className="registration-discount__clear" disabled={busy || recoveryBlocked} onClick={() => changeDiscountCode('')}>{t('Remover código', 'Remove code')}</button>
          </>}
          {canPriceVoucher && appliedCode && !activePrice && <p role="status">{t('A verificar o voucher…', 'Checking the voucher…')}</p>}
          {activePrice?.error && !error && !reviewedQuote && <p role="alert">
            {messages[activePrice.error.code || activePrice.error.message]?.[en ? 1 : 0]
              || preparationMessage(activePrice.error, t('Não foi possível verificar o voucher. Tente novamente.', 'The voucher could not be verified. Try again.'))}
          </p>}
          {activePrice?.quote && <p role="status">{t('Voucher aplicado.', 'Voucher applied.')}</p>}
        </form>
      </details>}
      {companyQuote && <button type="button" className="button button--dark" disabled={busy} onClick={confirmCompanyRegistration}>
        {busy ? t('A confirmar…', 'Confirming…') : t('Confirmar inscrição', 'Confirm registration')}
      </button>}
      {!companyQuote && !billingReady && <section className="registration-billing-required" aria-label={t('Dados obrigatórios para faturação', 'Required billing details')}>
        {billing.status === 'loading' ? <p role="status">{t('A confirmar os dados mínimos para emissão da fatura-recibo…', 'Checking the minimum invoice-receipt details…')}</p>
          : billing.status === 'error' ? <p role="alert">{messages[billing.code]?.[en ? 1 : 0] || t('Não foi possível confirmar os dados de faturação. Atualize esta consulta antes de preparar o pagamento.', 'Billing details could not be confirmed. Refresh this check before preparing payment.')}</p>
            : <><p>{t('Antes de preparar o pagamento, complete e guarde no Perfil os dados necessários para emitir a fatura-recibo:', 'Before preparing payment, complete and save the details needed for the invoice-receipt in your Profile:')}</p>
              <ul>{(billing.issues.length ? billing.issues : ['billing-customer-fields-invalid']).map(issue => <li key={issue}>{(billingIssueMessages[issue] || billingIssueMessages['billing-customer-fields-invalid'])[en ? 1 : 0]}</li>)}</ul></>}
        <Link to={billing.issues.includes('profile-phone-required') ? '/conta/perfil#profile-phone' : '/conta/perfil#faturacao'}>{t('Completar dados obrigatórios no Perfil', 'Complete required Profile details')}</Link>
        <button type="button" disabled={billing.status === 'loading' || busy} onClick={() => { if (!working.current) readBilling(); }}>{t('Atualizar dados de faturação', 'Refresh billing details')}</button>
      </section>}
      {retrySource && <p role="status">{t('Está a preparar uma nova tentativa para um pedido encerrado sem pagamento. Reveja o valor, os dados de faturação e o número MB WAY antes de confirmar.', 'You are preparing another attempt for an order closed without payment. Review the amount, billing details and MB WAY number before confirming.')}</p>}
      {!voucherOnly && methods.length > 0 && <fieldset disabled={busy || configBusy} className="registration-payment-methods"><legend>{t('Meio de pagamento', 'Payment method')}</legend>
        {methods.map(value => <label key={value}><input type="radio" name={`payment-method-${kind}`} value={value} checked={method === value} onChange={() => setMethod(value)} />{methodNames[value][en ? 1 : 0]}</label>)}
      </fieldset>}
      {!voucherOnly && method === 'mbway' && methods.includes('mbway') && <label className="registration-payment-phone">{t('Número MB WAY', 'MB WAY phone number')}
        <input type="tel" inputMode="tel" autoComplete="tel-national" value={phone} maxLength="20" placeholder="+351 9XXXXXXXX" disabled={busy} onChange={event => setPhone(event.target.value)} />
        <small>{t('Número português com 9 algarismos. Pode incluir +351. Receberá o pedido na aplicação MB WAY.', 'A nine-digit Portuguese number, optionally with +351. The request will arrive in the MB WAY app.')}</small>
      </label>}
      {!voucherOnly && method === 'stripe_card' && methods.includes('stripe_card') && <p>{t('Pague no checkout seguro da Stripe com Visa, Mastercard, American Express ou Discover. Apple Pay, Google Pay e Link são apresentados quando disponíveis para a conta e o dispositivo. Para MB WAY, escolha a opção própria.', 'Pay in secure Stripe Checkout with Visa, Mastercard, American Express or Discover. Apple Pay, Google Pay and Link appear when available for the account and device. For MB WAY, choose its separate option.')}</p>}
      {!companyQuote && !configBusy && methods.length === 0 && <p role={scheduledOpening && !configFailed ? 'status' : 'alert'}>{configFailed ? t('Não foi possível consultar os meios de pagamento. Atualize a página antes de criar um pedido.', 'Payment methods could not be loaded. Refresh this page before creating an order.') : scheduledOpening ? messages['registration-not-open'][en ? 1 : 0] : t('Os pagamentos estão temporariamente indisponíveis.', 'Payments are temporarily unavailable.')}</p>}
      {!voucherOnly && <p>{supplementary ? t('Este complemento tem um pagamento e uma fatura-recibo próprios. A inscrição original mantém-se paga.', 'This supplement has its own payment and invoice-receipt. The original registration stays paid.')
        : method === 'bank_transfer'
          ? t('Após a organização conferir o crédito na conta, o pagamento e a inscrição são confirmados automaticamente. A fatura-recibo ficará disponível no My CIRC após a emissão.', 'Once the organisers verify the credited amount, payment and registration are confirmed automatically. The invoice-receipt will be available in My CIRC once issued.')
          : `${REGISTRATION_CAPACITY_ENABLED
            ? t('A inscrição é confirmada após o pagamento e a verificação da lotação aplicável.', 'Registration is confirmed after payment and the applicable capacity check.')
            : t('A inscrição é confirmada após o pagamento.', 'Registration is confirmed after payment.')} ${t('A fatura-recibo ficará disponível no My CIRC após a emissão.', 'The invoice-receipt will be available in My CIRC once issued.')}`}</p>}
      {!companyQuote && <button type="button" className="button button--dark registration-checkout__finalize" disabled={busy || configBusy || recoveryBlocked || !eligible || !canReview || !billingReady} onClick={review}>{busy || configBusy || billing.status === 'loading' ? t('A consultar…', 'Loading…') : enteredCode ? t('Rever desconto e total', 'Review discount and total') : t('Finalizar compra', 'Proceed to checkout')}</button>}
      {customer && <div className="registration-invoice">
        {reviewedQuote.quote.discount && <p>{discountLabel(reviewedQuote.quote.discount)} <strong>−{money(reviewedQuote.quote.discount.amountCents)}</strong></p>}
        {reviewedQuote.quote.organizerBenefit && <p>{t('Voucher de organizador', 'Organiser voucher')} <strong>−{money(reviewedQuote.quote.organizerBenefit.amountCents)}</strong></p>}
        <p><strong>{t('Valor a pagar:', 'Amount to pay:')} {money(reviewedQuote.quote.amountCents)}</strong></p>
        {voucherOnly ? <p>{t('O desconto cobre o total. Pode confirmar a inscrição sem pagamento.', 'The discount covers the total. You can confirm registration without payment.')}</p> : <>
          <dl><dt>{t('Nome de faturação', 'Billing name')}</dt><dd>{customer.customer_business_name}</dd>
          <dt>{t('Identificação fiscal', 'Tax identifier')}</dt><dd>{customer.customer_tax_registration_number || t('Não indicada', 'Not provided')}</dd><dt>{t('Morada', 'Address')}</dt><dd>{customer.customer_address_detail}</dd>
          <dt>{t('Código postal e localidade', 'Postcode and city')}</dt><dd>{customer.customer_postcode} · {customer.customer_city}</dd><dt>{t('País', 'Country')}</dt><dd>{customer.customer_country}</dd></dl>
          <p>{t('Meio de pagamento', 'Payment method')}: <strong>{methodLabel}</strong>{method === 'mbway' && phoneValue ? ` · +351 ${phoneValue}` : ''}</p>
        </>}
        <label><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} disabled={busy} /> {voucherOnly
          ? t('Conferi o desconto e pretendo confirmar a inscrição.', 'I reviewed the discount and want to confirm registration.')
          : t('Conferi o valor, os dados de faturação e o meio de pagamento e pretendo criar este pedido.', 'I reviewed the amount, billing details and payment method and want to create this order.')}</label>
        <button type="button" className="button button--dark" onClick={create} disabled={busy || !confirmed || !eligible || !(voucherOnly || paymentReady) || !billingReady}>
          {voucherOnly ? t('Confirmar inscrição com desconto', 'Confirm registration with discount')
            : method === 'mbway' ? t('Enviar pedido MB WAY', 'Send MB WAY request') : method === 'bank_transfer' ? t('Preparar transferência bancária', 'Prepare bank transfer') : method === 'stripe_card' ? t('Preparar pagamento na Stripe', 'Prepare Stripe payment') : t('Gerar referência Multibanco', 'Generate Multibanco reference')}
        </button>
      </div>}
    </>}
    {companyConfirmed && <p role="status">{t('Inscrição confirmada com voucher.', 'Registration confirmed with a voucher.')}</p>}
    {id && <>
      <p>{t('Pedido:', 'Order:')} <code>{id}</code></p>
      <button type="button" onClick={() => refresh()} disabled={busy}>{voucherOnly || voucherOrder
        ? t('Atualizar estado da inscrição', 'Refresh registration status') : t('Atualizar estado do pagamento', 'Refresh payment status')}</button>
      {!voucherOnly && !voucherOrder && order?.status !== 'paid' && <p>{t('Use este pedido até à sua conclusão. Uma resposta demorada não exige um novo pagamento.', 'Use this order until it is completed. A slow response does not require a new payment.')}</p>}
    </>}
    {order && <div className="registration-invoice">
      {order.discount && <p>{discountLabel(order.discount)} <strong>−{money(order.discount.amountCents)}</strong></p>}
      {order.organizerBenefit && <p>{t('Voucher de organizador', 'Organiser voucher')} <strong>−{money(order.organizerBenefit.amountCents)}</strong></p>}
      <p>{t('Valor:', 'Amount:')} {money(order.amountCents)}</p>
      {order.status === 'paid' && order.capacityStatus === 'review_required' && <p role="status">{t('O pagamento foi recebido. A inscrição ou vaga aguarda conferência da organização por causa da lotação. Não efetue outro pagamento.', 'Payment was received. The registration or place awaits organiser review because of capacity. Do not make another payment.')}</p>}
      {order.status === 'pending' && order.method === 'multibanco' && <dl><dt>{t('Entidade', 'Entity')}</dt><dd>{order.entity}</dd><dt>{t('Referência', 'Reference')}</dt><dd>{order.reference}</dd></dl>}
      {order.status === 'pending' && order.method === 'mbway' && <div>
        <p>{t('Confirme este pedido na aplicação MB WAY. A confirmação do pagamento será recebida automaticamente.', 'Confirm this request in the MB WAY app. Payment confirmation will be received automatically.')}</p>
        {order.expiresAt && Number.isFinite(Date.parse(order.expiresAt)) && <p>{t('Prazo indicado para aprovação', 'Approval deadline')}: {new Date(order.expiresAt).toLocaleString(en ? 'en-GB' : 'pt-PT', { timeZone: 'Europe/Lisbon' })} ({t('hora de Lisboa', 'Lisbon time')})</p>}
        <p>{t('Se o prazo terminar, consulte este pedido na MB WAY antes de tentar outro pagamento. Esta consulta verifica o pedido existente e não envia um novo pedido de pagamento.', 'If the deadline passes, check this request with MB WAY before attempting another payment. This checks the existing request and does not send a new payment request.')}</p>
      </div>}
      {order.method === 'mbway' && ['pending', 'creation_unknown'].includes(order.status) && Boolean(order.reference) && <button type="button" disabled={busy} onClick={reconcileMbway}>{t('Consultar pedido na MB WAY', 'Check request with MB WAY')}</button>}
      {order.method === 'stripe_card' && <section aria-label={t('Pagamento na Stripe', 'Stripe payment')}>
        {order.status === 'pending' && <p>{t('Use o mesmo pedido para concluir o pagamento. Voltar ao My CIRC ou fechar o checkout não confirma nem cancela o pagamento.', 'Use the same order to complete payment. Returning to My CIRC or closing Checkout does not confirm or cancel payment.')}</p>}
        {checkoutUrl && <p><a className="button button--dark" href={checkoutUrl} rel="noopener noreferrer" referrerPolicy="no-referrer">{t('Continuar para pagamento', 'Continue to payment')}</a></p>}
        {stripeOpen && !checkoutUrl && <p role="alert">{t('Não foi possível disponibilizar um endereço seguro para este pedido. Consulte o estado ou contacte a organização; não crie outro pagamento.', 'A safe payment link could not be provided for this order. Check its status or contact the organisers; do not create another payment.')}</p>}
        {order.status === 'pending' && stripeDeadline && Number.isFinite(stripeDeadline.getTime()) && <p>{t('Prazo indicado pela Stripe', 'Stripe expiry time')}: {stripeDeadline.toLocaleString(en ? 'en-GB' : 'pt-PT', { timeZone:'Europe/Lisbon' })} ({t('hora de Lisboa', 'Lisbon time')})</p>}
        {order.status === 'pending' && stripe?.status === 'complete' && <p>{t('A conclusão deste pagamento está a ser confirmada. Aguarde a atualização e não efetue outro pagamento.', 'Completion of this payment is being confirmed. Wait for the update and do not make another payment.')}</p>}
        {['expired', 'cancelled'].includes(order.status) && <p>{t('Este pedido foi encerrado. Contacte a organização antes de preparar outro pagamento.', 'This request is closed. Contact the organisers before preparing another payment.')}</p>}
        {['pending', 'creating', 'creation_unknown'].includes(order.status) && <button type="button" disabled={busy} onClick={reconcileStripe}>{stripeSession(order.reference) ? t('Consultar pedido na Stripe', 'Check request with Stripe') : t('Recuperar ligação de pagamento', 'Recover payment link')}</button>}
      </section>}
      {canRetryOrder(order) && <div><p>{t('O encerramento sem pagamento foi confirmado. Pode preparar outra tentativa e voltar a conferir os dados antes de enviar um novo pedido.', 'Closure without payment was confirmed. You can prepare another attempt and review the details before sending a new request.')}</p><button type="button" disabled={busy} onClick={prepareRetry}>{t('Preparar nova tentativa de pagamento', 'Prepare another payment attempt')}</button></div>}
      {bankPending && <section className="registration-bank-transfer" aria-label={t('Instruções de transferência bancária', 'Bank transfer instructions')}>
        {[bank.payee, bank.iban, bank.paymentReference].every(value => typeof value === 'string' && value.trim()) ? <>
          <dl><dt>{t('Titular', 'Account holder')}</dt><dd>{bank.payee}</dd><dt>IBAN</dt><dd><strong>{bank.iban}</strong></dd><dt>{t('Referência a indicar na transferência', 'Transfer reference')}</dt><dd>{bank.paymentReference}</dd></dl>
          <div className="registration-bank-transfer__copy"><button type="button" onClick={() => copyPaymentText(bank.iban, 'iban')}>{t('Copiar IBAN', 'Copy IBAN')}</button><button type="button" onClick={() => copyPaymentText(bank.paymentReference, 'reference')}>{t('Copiar referência', 'Copy reference')}</button></div>
          {copyMessage && <p role="status">{copyMessage}</p>}
          <p>{t('Indique a referência apresentada para identificar o seu pagamento. A inscrição será confirmada após a organização conferir a entrada do valor na conta.', 'Include the displayed reference to identify your payment. Registration will be confirmed after the organisers verify the amount credited to the account.')}</p>
          {bank.status === 'under_review' && <p role="status">{t('Transferência comunicada — aguarda conferência da organização.', 'Transfer reported — awaiting organiser review.')}</p>}
          {canReportBankTransfer && <form onSubmit={reportBankTransfer}>
            <label>{t('Observação para a organização (opcional)', 'Note for the organisers (optional)')}<textarea value={bankNote} maxLength="500" disabled={busy || bankReportNeedsRefresh} onChange={event => setBankNote(event.target.value)} /></label>
            <label><input type="checkbox" checked={bankDeclared} disabled={busy || bankReportNeedsRefresh} onChange={event => setBankDeclared(event.target.checked)} />{t('Já efetuei a transferência e pretendo comunicá-la à organização para conferência.', 'I have made the transfer and want to report it to the organisers for verification.')}</label>
            <button type="submit" disabled={busy || bankReportNeedsRefresh || !bankDeclared}>{t('Comunicar transferência efetuada', 'Report completed transfer')}</button>
          </form>}
        </> : <p role="alert">{t('Os dados bancários deste pedido não estão disponíveis. Atualize o estado antes de efetuar a transferência.', 'Bank details for this order are unavailable. Refresh its status before making the transfer.')}</p>}
      </section>}
      {order.fiscalDocumentNo && <p>{t('Fatura-recibo:', 'Invoice-receipt:')} <strong>{order.fiscalDocumentNo}</strong></p>}
      {order.status === 'paid' && order.fiscalStatus === 'review_required' && <p role="status">{t('O pagamento está confirmado. A fatura-recibo está pendente de conferência pela organização; não efetue outro pagamento.', 'Payment is confirmed. The invoice-receipt awaits organiser review; do not make another payment.')}</p>}
      {order.method === 'stripe_card' && order.status === 'paid' && !['issued', 'review_required'].includes(order.fiscalStatus) && <p role="status">{t('O pagamento está confirmado. A fatura-recibo está em processamento e ficará disponível no My CIRC; não efetue outro pagamento.', 'Payment is confirmed. The invoice-receipt is being processed and will be available in My CIRC; do not make another payment.')}</p>}
      {supplementary && order.status === 'paid' && order.fiscalStatus !== 'issued' && <p>{t('A faturação deste pedido ainda está em processamento. Aguarde a conclusão ou contacte a organização antes de preparar outro complemento.', 'This order invoice is still being processed. Wait for completion or contact the organisers before preparing another supplement.')}</p>}
      {supplementary && order.status === 'paid' && order.fiscalStatus === 'issued' && order.capacityStatus !== 'review_required' && <button type="button" onClick={newPurchase} disabled={busy}>{t('Preparar nova compra', 'Prepare another purchase')}</button>}
    </div>}
    {error && <p role="alert">{error}</p>}
    <Link className="registration-checkout__billing-link" to="/conta/perfil#faturacao">{t('Editar dados de faturação', 'Edit billing details')}</Link>
  </section>;
}
