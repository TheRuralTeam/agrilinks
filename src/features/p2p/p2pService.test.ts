import { beforeEach, describe, expect, it, vi } from 'vitest'
import { supabase } from '../../integrations/supabase/client'
import {
  confirmP2PDestinationMatch,
  confirmP2PPaymentReceived,
  fetchP2PManualBankEnabled,
  fetchP2PBeneficiaryOnboardingEnabled,
  fetchP2PFundTrace,
  fetchP2POrderPaymentInstructions,
  fetchPendingP2PBankAccounts,
  reconcileAndCompleteP2POrder,
  reviewP2PBeneficiaryApplication,
  submitP2PBankAccount,
  submitP2PPaymentTrace,
  setP2PBeneficiaryAvailability,
  verifyP2PBankAccount,
  createP2PPaymentProofLink,
} from './p2pService'

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  getUser: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
  createSignedUrl: vi.fn(),
}))

vi.mock('../../integrations/supabase/client', () => ({
  supabase: {
    rpc: mocks.rpc,
    auth: { getUser: mocks.getUser },
    storage: {
      from: vi.fn(() => ({
        upload: mocks.upload,
        remove: mocks.remove,
        createSignedUrl: mocks.createSignedUrl,
      })),
    },
  },
}))

const rpc = vi.mocked(supabase.rpc)
const proofFile = () => new File(['%PDF-1.4\nbank receipt'], 'receipt.pdf', { type: 'application/pdf' })

describe('manual P2P bank transfer service', () => {
  beforeEach(() => {
    rpc.mockReset()
    mocks.getUser.mockReset().mockResolvedValue({
      data: { user: { id: 'buyer-1' } },
      error: null,
    })
    mocks.upload.mockReset().mockResolvedValue({ data: { path: 'proof' }, error: null })
    mocks.remove.mockReset().mockResolvedValue({ data: [], error: null })
    mocks.createSignedUrl.mockReset().mockResolvedValue({
      data: { signedUrl: 'https://private.example/proof' },
      error: null,
    })
    vi.spyOn(crypto, 'randomUUID').mockReturnValue('00000000-0000-4000-8000-000000000001')
  })

  it('fails closed until the server confirms the manual transfer gate is enabled', async () => {
    rpc.mockResolvedValueOnce({ data: false, error: null } as never)
    await expect(fetchP2PManualBankEnabled()).resolves.toBe(false)
    expect(rpc).toHaveBeenCalledWith('is_p2p_manual_bank_enabled')

    rpc.mockResolvedValueOnce({ data: null, error: new Error('RPC unavailable') } as never)
    await expect(fetchP2PManualBankEnabled()).rejects.toThrow('RPC unavailable')
  })

  it('does not report availability updated for a beneficiary that is not active', async () => {
    rpc.mockResolvedValueOnce({ data: false, error: null } as never)

    await expect(setP2PBeneficiaryAvailability('online'))
      .rejects.toThrow('P2P_BENEFICIARY_NOT_ACTIVE')
    expect(rpc).toHaveBeenCalledWith('set_p2p_beneficiary_availability', { p_status: 'online' })
  })

  it('uses the separate onboarding gate without changing the live payment gate', async () => {
    rpc.mockResolvedValueOnce({ data: true, error: null } as never)
    await expect(fetchP2PBeneficiaryOnboardingEnabled()).resolves.toBe(true)
    expect(rpc).toHaveBeenCalledWith('is_p2p_beneficiary_onboarding_enabled')

    rpc.mockResolvedValueOnce({ data: false, error: null } as never)
    await expect(fetchP2PManualBankEnabled()).resolves.toBe(false)
    expect(rpc).toHaveBeenLastCalledWith('is_p2p_manual_bank_enabled')
  })

  it('submits bank details for review without activating the account in the client', async () => {
    rpc.mockResolvedValueOnce({ data: 'account-1', error: null } as never)

    await expect(submitP2PBankAccount({
      accountIdentifier: '  AO06 0000 0000  ',
      accountHolder: '  Beneficiário Verificado  ',
      instructions: '  Referência operação  ',
      maxAmount: 100000,
    })).resolves.toBe('account-1')

    expect(rpc).toHaveBeenCalledWith('submit_p2p_beneficiary_bank_account', {
      p_account_identifier: 'AO06 0000 0000',
      p_account_holder: 'Beneficiário Verificado',
      p_instructions: 'Referência operação',
      p_max_amount: 100000,
    })
  })

  it('loads transfer instructions through the order-scoped RPC', async () => {
    rpc.mockResolvedValueOnce({
      data: [{
        id: 'account-1',
        beneficiary_id: 'beneficiary-1',
        beneficiary_legal_name: 'Beneficiário Verificado',
        channel: 'bank_transfer',
        account_identifier: 'AO06 0000 0000',
        account_holder: 'Beneficiário Verificado',
        currency: 'AOA',
        instructions: null,
      }],
      error: null,
    } as never)

    await expect(fetchP2POrderPaymentInstructions('order-1')).resolves.toMatchObject({
      id: 'account-1',
      currency: 'AOA',
    })
    expect(rpc).toHaveBeenCalledWith('get_p2p_order_payment_instructions', {
      p_p2p_order_id: 'order-1',
    })
  })

  it('records a server-verified beneficiary destination match', async () => {
    rpc.mockResolvedValueOnce({ data: true, error: null } as never)
    await expect(confirmP2PDestinationMatch('order-1')).resolves.toBe(true)
    expect(rpc).toHaveBeenCalledWith('confirm_p2p_destination_match', {
      p_p2p_order_id: 'order-1',
    })

    rpc.mockResolvedValueOnce({ data: null, error: new Error('P2P_DESTINATION_NAME_MISMATCH') } as never)
    await expect(confirmP2PDestinationMatch('order-1')).rejects.toThrow('P2P_DESTINATION_NAME_MISMATCH')
  })

  it('records the beneficiary receipt acknowledgement without treating it as bank reconciliation', async () => {
    rpc.mockResolvedValueOnce({ data: 'order-1', error: null } as never)
    await expect(confirmP2PPaymentReceived('order-1')).resolves.toBe('order-1')
    expect(rpc).toHaveBeenCalledWith('confirm_p2p_payment_received', {
      p_p2p_order_id: 'order-1',
    })

    rpc.mockResolvedValueOnce({ data: null, error: new Error('P2P_ORDER_NOT_READY_FOR_BENEFICIARY_CONFIRMATION') } as never)
    await expect(confirmP2PPaymentReceived('order-1'))
      .rejects.toThrow('P2P_ORDER_NOT_READY_FOR_BENEFICIARY_CONFIRMATION')
  })

  it('records declared payment origin and propagates transfer details to the trace RPC', async () => {
    rpc.mockResolvedValueOnce({ data: 'order-1', error: null } as never)

    await expect(submitP2PPaymentTrace({
      orderId: 'order-1',
      transferReference: '  TRX-123  ',
      sourceBankName: '  Banco de Angola  ',
      sourceAccountLast4: ' ab12 ',
      sourceHolderDeclared: '  Comprador  ',
      sourceTransferAt: '2026-12-01T10:00:00.000Z',
      proofFile: proofFile(),
    })).resolves.toBe('order-1')

    expect(mocks.upload).toHaveBeenCalledWith(
      'order-1/buyer-1/00000000-0000-4000-8000-000000000001.pdf',
      expect.any(File),
      { contentType: 'application/pdf', upsert: false },
    )
    expect(rpc).toHaveBeenCalledWith('submit_p2p_payment_trace_with_proof', {
      p_p2p_order_id: 'order-1',
      p_transfer_reference: 'TRX-123',
      p_source_bank_name: 'Banco de Angola',
      p_source_account_last4: 'AB12',
      p_source_holder_declared: 'Comprador',
      p_source_transfer_at: '2026-12-01T10:00:00.000Z',
      p_proof_path: 'order-1/buyer-1/00000000-0000-4000-8000-000000000001.pdf',
    })
  })

  it('rejects payment proofs larger than 3 MiB before requesting authentication or uploading', async () => {
    const oversized = new File([new Uint8Array(3 * 1024 * 1024 + 1)], 'receipt.pdf', { type: 'application/pdf' })
    await expect(submitP2PPaymentTrace({
      orderId: 'order-1',
      transferReference: 'TRX-123',
      sourceBankName: 'Banco de Angola',
      sourceAccountLast4: '1234',
      sourceHolderDeclared: 'Comprador',
      sourceTransferAt: '2026-12-01T10:00:00.000Z',
      proofFile: oversized,
    })).rejects.toThrow('até 3 MB')
    expect(mocks.getUser).not.toHaveBeenCalled()
    expect(mocks.upload).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
  })

  it('rejects incomplete source data and loads an authorized operation trace', async () => {
    await expect(submitP2PPaymentTrace({
      orderId: 'order-1',
      transferReference: 'TRX-123',
      sourceBankName: 'Banco de Angola',
      sourceAccountLast4: '123',
      sourceHolderDeclared: 'Comprador',
      sourceTransferAt: '2026-12-01T10:00:00.000Z',
      proofFile: proofFile(),
    })).rejects.toThrow('P2P_SOURCE_TRACE_AND_VALID_PAYMENT_PROOF_REQUIRED')
    expect(rpc).not.toHaveBeenCalled()

    await expect(submitP2PPaymentTrace({
      orderId: 'order-1',
      transferReference: 'TRX-123',
      sourceBankName: 'Banco de Angola',
      sourceAccountLast4: '1234',
      sourceHolderDeclared: 'Comprador',
      sourceTransferAt: '2026-12-01T10:00:00.000Z',
      proofFile: new File(['bad'], 'receipt.txt', { type: 'text/plain' }),
    })).rejects.toThrow('P2P_SOURCE_TRACE_AND_VALID_PAYMENT_PROOF_REQUIRED')
    expect(mocks.upload).not.toHaveBeenCalled()

    rpc.mockResolvedValueOnce({
      data: [{
        p2p_order_id: 'order-1',
        source_verification_status: 'declared',
        destination_holder: 'Beneficiário Verificado',
        destination_account_last4: '1234',
        credit_verification_status: 'pending',
      }],
      error: null,
    } as never)
    await expect(fetchP2PFundTrace('order-1')).resolves.toMatchObject({
      p2p_order_id: 'order-1',
      source_verification_status: 'declared',
      credit_verification_status: 'pending',
    })

    expect(rpc).toHaveBeenCalledWith('get_p2p_fund_trace', {
      p_p2p_order_id: 'order-1',
    })
  })

  it('removes an uploaded proof when the server refuses to submit the payment trace', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: new Error('P2P_ORDER_EXPIRED') } as never)
    await expect(submitP2PPaymentTrace({
      orderId: 'order-1',
      transferReference: 'TRX-123',
      sourceBankName: 'Banco de Angola',
      sourceAccountLast4: '1234',
      sourceHolderDeclared: 'Comprador',
      sourceTransferAt: '2026-12-01T10:00:00.000Z',
      proofFile: proofFile(),
    })).rejects.toThrow('P2P_ORDER_EXPIRED')
    expect(mocks.remove).toHaveBeenCalledWith([
      'order-1/buyer-1/00000000-0000-4000-8000-000000000001.pdf',
    ])
  })

  it('creates a short-lived participant-authorized proof link', async () => {
    await expect(createP2PPaymentProofLink('order-1/buyer-1/proof-id.pdf'))
      .resolves.toBe('https://private.example/proof')
    expect(mocks.createSignedUrl).toHaveBeenCalledWith('order-1/buyer-1/proof-id.pdf', 60)
  })

  it('requires a successful admin verification response', async () => {
    rpc.mockResolvedValueOnce({ data: true, error: null } as never)
    await expect(verifyP2PBankAccount('account-1', 'evidence-1', 'Titular confirmado'))
      .resolves.toBe(true)
    expect(rpc).toHaveBeenCalledWith('admin_verify_p2p_bank_account', {
      p_account_id: 'account-1',
      p_evidence_reference: 'evidence-1',
      p_reviewer_note: 'Titular confirmado',
    })

    rpc.mockResolvedValueOnce({ data: false, error: null } as never)
    await expect(verifyP2PBankAccount('account-1', 'evidence-1'))
      .rejects.toThrow('P2P_BANK_ACCOUNT_VERIFICATION_FAILED')
  })

  it('requires independent bank reconciliation details to complete an operation', async () => {
    rpc.mockResolvedValueOnce({ data: 'order-1', error: null } as never)
    await expect(reconcileAndCompleteP2POrder({
      orderId: 'order-1',
      bankCreditReference: 'BANK-CREDIT-1',
      creditedAmount: 25000,
      creditedAt: '2026-12-01T10:00:00.000Z',
      evidenceReference: 'statement-2026-12-01-row-14',
      reviewerNote: 'Crédito confirmado no portal bancário',
    })).resolves.toBe('order-1')

    expect(rpc).toHaveBeenCalledWith('admin_reconcile_complete_p2p_order', {
      p_p2p_order_id: 'order-1',
      p_bank_credit_reference: 'BANK-CREDIT-1',
      p_credited_amount: 25000,
      p_credited_at: '2026-12-01T10:00:00.000Z',
      p_evidence_reference: 'statement-2026-12-01-row-14',
      p_reviewer_note: 'Crédito confirmado no portal bancário',
    })
  })

  it('assigns a verification level only with the independent review evidence reference', async () => {
    rpc.mockResolvedValueOnce({ data: 'beneficiary-1', error: null } as never)
    await expect(reviewP2PBeneficiaryApplication({
      applicationId: 'application-1',
      decision: 'approved',
      verificationLevel: 2,
      evidenceReference: 'kyc-case-2026-114',
    })).resolves.toBe('beneficiary-1')

    expect(rpc).toHaveBeenCalledWith('admin_review_p2p_beneficiary_application_with_level', {
      p_application_id: 'application-1',
      p_decision: 'approved',
      p_verification_level: 2,
      p_evidence_reference: 'kyc-case-2026-114',
    })
  })

  it('propagates unavailable admin queues and RPC failures', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: new Error('RPC unavailable') } as never)
    await expect(fetchPendingP2PBankAccounts()).rejects.toThrow('RPC unavailable')

    rpc.mockResolvedValueOnce({ data: null, error: new Error('Bank reconciliation failed') } as never)
    await expect(reconcileAndCompleteP2POrder({
      orderId: 'order-1',
      bankCreditReference: 'BANK-CREDIT-1',
      creditedAmount: 1,
      creditedAt: '2026-12-01T10:00:00.000Z',
      evidenceReference: 'statement-row-1',
    })).rejects.toThrow('Bank reconciliation failed')
  })
})
