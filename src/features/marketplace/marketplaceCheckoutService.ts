import { supabase } from '../../integrations/supabase/client'

export interface MarketplaceCheckoutSummary {
  pre_order_id: string
  product_total: number
  freight_total: number
  total: number
  currency: string
  payment_ready: boolean
  reason: string
}

const fallbackIdempotencyKeys = new Map<string, string>()
const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function marketplacePaymentStorageKey(preOrderId: string, providerId: string) {
  return `agrilink:marketplace-payment:${providerId}:${preOrderId}`
}

function getMarketplacePaymentIdempotencyKey(preOrderId: string, providerId: string) {
  const storageKey = marketplacePaymentStorageKey(preOrderId, providerId)
  try {
    const storedKey = window.sessionStorage.getItem(storageKey)
    if (storedKey && UUID_V4_PATTERN.test(storedKey)) return storedKey
  } catch {
    // Keep an in-memory fallback when browser storage is unavailable.
  }

  const fallbackKey = fallbackIdempotencyKeys.get(storageKey)
  if (fallbackKey) return fallbackKey

  const key = crypto.randomUUID()
  fallbackIdempotencyKeys.set(storageKey, key)
  try {
    window.sessionStorage.setItem(storageKey, key)
  } catch {
    // The in-memory key still protects retries within this page lifetime.
  }
  return key
}

function rotateMarketplacePaymentIdempotencyKey(preOrderId: string, providerId: string) {
  const storageKey = marketplacePaymentStorageKey(preOrderId, providerId)
  const key = crypto.randomUUID()
  fallbackIdempotencyKeys.set(storageKey, key)
  try {
    window.sessionStorage.setItem(storageKey, key)
  } catch {
    // The in-memory key remains available for the next retry.
  }
  return key
}

export async function getMarketplaceCheckoutSummary(preOrderId: string) {
  const { data, error } = await supabase.rpc('get_marketplace_checkout_summary', {
    p_pre_order_id: preOrderId,
  })
  if (error) throw error
  return (Array.isArray(data) ? data[0] : data) as MarketplaceCheckoutSummary | null
}

export async function createMarketplacePaymentIntent(
  preOrderId: string,
  providerId: string,
) {
  const { data, error } = await supabase.functions.invoke(
    'create-marketplace-payment-intent',
    {
      body: {
        pre_order_id: preOrderId,
        provider_id: providerId,
        idempotency_key: getMarketplacePaymentIdempotencyKey(preOrderId, providerId),
      },
    },
  )

  if (error) throw error
  return data as {
    intent_id: string
    pre_order_id: string
    amount: string
    currency: string
    status: string
    checkout_url: string | null
  }
}


export interface AuthorizedPaymentRecipient {
  id: string
  display_name: string
  channel: 'bank_transfer' | 'multicaixa_express' | 'unitel_money' | 'afrimoney' | 'paypay'
  account_identifier: string
  account_holder: string
  instructions: string | null
  currency: string
}

export async function getMarketplacePaymentRecipients(preOrderId: string) {
  const { data, error } = await supabase.rpc('get_marketplace_payment_recipients', {
    p_pre_order_id: preOrderId,
  })
  if (error) throw error
  return (data ?? []) as AuthorizedPaymentRecipient[]
}

export async function createAuthorizedRecipientPaymentIntent(
  preOrderId: string,
  recipientId: string,
) {
  const providerId = `agrilink_authorized_recipient:${recipientId}`
  const request = (idempotencyKey: string) =>
    supabase.rpc('create_authorized_recipient_payment_intent', {
      p_pre_order_id: preOrderId,
      p_recipient_id: recipientId,
      p_idempotency_key: idempotencyKey,
    })

  let result = await request(getMarketplacePaymentIdempotencyKey(preOrderId, providerId))
  if (result.error) throw result.error

  let intent = (Array.isArray(result.data) ? result.data[0] : result.data) as {
    intent_id: string
    pre_order_id: string
    amount: number
    currency: string
    status: string
    recipient_id: string
    recipient_name: string
    account_identifier: string
  } | null

  // The server correctly returns an existing intent for an idempotency key.
  // Rotate only terminal intents so an expired/failed transfer can be retried,
  // while pending/processing requests remain protected from duplicate creation.
  const terminalStatuses = new Set(['expired', 'failed', 'cancelled', 'canceled'])
  if (intent && terminalStatuses.has(intent.status.toLowerCase())) {
    result = await request(rotateMarketplacePaymentIdempotencyKey(preOrderId, providerId))
    if (result.error) throw result.error
    intent = (Array.isArray(result.data) ? result.data[0] : result.data) as typeof intent
  }

  if (!intent) throw new Error('PAYMENT_INTENT_NOT_RETURNED')
  return intent
}

export async function submitAuthorizedRecipientPaymentProof(
  intentId: string,
  transferReference: string,
  note?: string,
) {
  const { data, error } = await supabase.rpc('submit_authorized_recipient_payment_proof', {
    p_intent_id: intentId,
    p_transfer_reference: transferReference,
    ...(note !== undefined ? { p_note: note } : {}),
  })
  if (error) throw error
  if (data !== true) throw new Error('PAYMENT_INTENT_EXPIRED')
  return data as boolean
}

export async function confirmFreightReceipt(freightLoadId: string) {
  const { error } = await supabase.rpc('confirm_freight_receipt', {
    p_freight_load_id: freightLoadId,
  })
  if (error) throw error
  return true
}

const PROOF_MAX=3*1024*1024, PROOF_TYPES=new Set(['application/pdf','image/jpeg','image/png','image/webp']);
async function readMarketplaceProofBlob(blob:Blob):Promise<ArrayBuffer>{
 if(typeof blob.arrayBuffer==='function')return blob.arrayBuffer();
 return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>reader.result instanceof ArrayBuffer?resolve(reader.result):reject(new Error('Não foi possível ler o comprovativo.'));reader.onerror=()=>reject(reader.error??new Error('Não foi possível ler o comprovativo.'));reader.readAsArrayBuffer(blob)});
}
async function uploadMarketplaceProof(intentId:string,file:File){
 if(!PROOF_TYPES.has(file.type)||file.size<=0||file.size>PROOF_MAX)throw new Error('Anexa PDF, JPG, PNG ou WebP até 3 MB.');
 const b=new Uint8Array(await readMarketplaceProofBlob(file.slice(0,12))), starts=(...s:number[])=>s.every((v,i)=>b[i]===v);
 const valid=file.type==='application/pdf'?new TextDecoder().decode(b.slice(0,5))==='%PDF-':file.type==='image/jpeg'?starts(255,216,255):file.type==='image/png'?starts(137,80,78,71,13,10,26,10):new TextDecoder().decode(b.slice(0,4))==='RIFF'&&new TextDecoder().decode(b.slice(8,12))==='WEBP';
 if(!valid)throw new Error('O conteúdo não corresponde ao formato declarado.');
 const {data,error}=await supabase.auth.getUser();if(error)throw error;if(!data.user)throw new Error('AUTH_REQUIRED');
 const ext=({'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png','image/webp':'webp'} as Record<string,string>)[file.type],path=data.user.id+'/'+intentId+'/'+crypto.randomUUID()+'.'+ext;
 const {error:e}=await supabase.storage.from('marketplace-payment-proofs').upload(path,file,{contentType:file.type,upsert:false});if(e)throw e;return path;
}
export interface MarketplacePaymentProofRecord{payment_intent_id:string;pre_order_id:string;status:string;transfer_reference:string|null;note:string|null;proof_path:string|null;submitted_at:string|null;review_started_at:string|null}
export async function fetchMyMarketplacePaymentProofs(ids:string[]){if(!ids.length)return[] as MarketplacePaymentProofRecord[];const {data,error}=await(supabase as any).rpc('get_my_marketplace_payment_proofs',{p_pre_order_ids:ids});if(error)throw error;return(data??[])as MarketplacePaymentProofRecord[]}
export async function submitAuthorizedRecipientPaymentProofWithFile(intentId:string,reference:string,note:string|undefined,file:File){
 const path=await uploadMarketplaceProof(intentId,file),{data,error}=await(supabase as any).rpc('submit_authorized_recipient_payment_proof_with_file',{p_intent_id:intentId,p_transfer_reference:reference,p_note:note??null,p_proof_path:path});
 if(error||data!==true){const {error:cleanup}=await supabase.storage.from('marketplace-payment-proofs').remove([path]);if(cleanup)throw new Error('Falha ao limpar ficheiro temporário: '+cleanup.message);if(error)throw error;throw new Error('PAYMENT_INTENT_EXPIRED')}return true;
}
export async function replaceAuthorizedRecipientPaymentProof(input:{intentId:string;reference:string;note?:string;file?:File|null;previousPath?:string|null}){
 const path=input.file?await uploadMarketplaceProof(input.intentId,input.file):null,{data,error}=await(supabase as any).rpc('replace_authorized_recipient_payment_proof',{p_intent_id:input.intentId,p_transfer_reference:input.reference,p_note:input.note??null,p_new_proof_path:path});
 if(error||data!==true){if(path){const {error:e}=await supabase.storage.from('marketplace-payment-proofs').remove([path]);if(e)throw new Error('Falha ao limpar ficheiro temporário: '+e.message)}if(error)throw error;throw new Error('PAYMENT_PROOF_EDIT_LOCKED_AFTER_REVIEW')}
 if(path&&input.previousPath){const {error:e}=await supabase.storage.from('marketplace-payment-proofs').remove([input.previousPath]);if(e)throw new Error('A prova foi alterada, mas a versão anterior não foi removida: '+e.message)}return true;
}
export async function createMarketplacePaymentProofLink(path:string){const {data,error}=await supabase.storage.from('marketplace-payment-proofs').createSignedUrl(path,60);if(error)throw error;return data.signedUrl}
