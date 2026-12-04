import { beforeEach, describe, expect, it, vi } from 'vitest'
import { supabase } from '../../integrations/supabase/client'
import {
  archiveP2PBeneficiaryAccount,
  createP2PBeneficiaryApplicationForUser,
  fetchAdminP2PBeneficiaries,
  fetchAdminP2PBeneficiaryAccounts,
  fetchP2PBeneficiaryControlHistory,
  setP2PBeneficiaryControl,
} from './financeAdminService'

vi.mock('../../integrations/supabase/client', () => ({
  supabase: { rpc: vi.fn() },
}))

const rpc = vi.mocked(supabase.rpc)

describe('finance P2P administration service', () => {
  beforeEach(() => rpc.mockReset())

  it('creates a pending P2P application for a user via the restricted admin RPC', async () => {
    rpc.mockResolvedValueOnce({ data: 'application-1', error: null } as never)
    await expect(createP2PBeneficiaryApplicationForUser('user-1')).resolves.toBe('application-1')
    expect(rpc).toHaveBeenCalledWith('admin_create_p2p_beneficiary_application', {
      p_user_id: 'user-1',
    })

    rpc.mockResolvedValueOnce({ data: null, error: new Error('USER_ADMIN_REQUIRED') } as never)
    await expect(createP2PBeneficiaryApplicationForUser('user-2')).rejects.toThrow('USER_ADMIN_REQUIRED')

    rpc.mockResolvedValueOnce({ data: null, error: null } as never)
    await expect(createP2PBeneficiaryApplicationForUser('user-3'))
      .rejects.toThrow('O servidor não confirmou a criação da candidatura P2P.')
  })

  it('loads beneficiaries through the finance-authorized RPC and surfaces access failures', async () => {
    rpc.mockResolvedValueOnce({ data: [], error: null } as never)
    await expect(fetchAdminP2PBeneficiaries()).resolves.toEqual([])
    expect(rpc).toHaveBeenCalledWith('admin_list_p2p_beneficiaries')

    rpc.mockResolvedValueOnce({ data: null, error: new Error('PAYMENT_ADMIN_REQUIRED') } as never)
    await expect(fetchAdminP2PBeneficiaries()).rejects.toThrow('PAYMENT_ADMIN_REQUIRED')
  })

  it('records a reasoned beneficiary action and rejects unconfirmed changes', async () => {
    rpc.mockResolvedValueOnce({ data: true, error: null } as never)
    await expect(setP2PBeneficiaryControl({
      beneficiaryId: 'beneficiary-1',
      action: 'ban',
      reason: '  KYC inconsistente  ',
    })).resolves.toBeUndefined()
    expect(rpc).toHaveBeenCalledWith('admin_set_p2p_beneficiary_control', {
      p_beneficiary_id: 'beneficiary-1',
      p_action: 'ban',
      p_reason: 'KYC inconsistente',
    })

    rpc.mockResolvedValueOnce({ data: false, error: null } as never)
    await expect(setP2PBeneficiaryControl({
      beneficiaryId: 'beneficiary-1',
      action: 'suspend',
      reason: 'Revisão pendente',
    })).rejects.toThrow('A alteração administrativa não foi confirmada.')
  })

  it('fetches the append-only control history', async () => {
    rpc.mockResolvedValueOnce({ data: [], error: null } as never)
    await expect(fetchP2PBeneficiaryControlHistory('beneficiary-1')).resolves.toEqual([])
    expect(rpc).toHaveBeenCalledWith('admin_list_p2p_beneficiary_control_events', {
      p_beneficiary_id: 'beneficiary-1',
    })
  })
  it('lists all beneficiary accounts and archives with a required reason through admin RPCs', async () => {
    rpc.mockResolvedValueOnce({ data: [{ account_id: 'account-1', archived_at: null }], error: null } as never)
    await expect(fetchAdminP2PBeneficiaryAccounts()).resolves.toEqual([{ account_id: 'account-1', archived_at: null }])
    expect(rpc).toHaveBeenCalledWith('admin_list_p2p_beneficiary_accounts')

    rpc.mockResolvedValueOnce({ data: true, error: null } as never)
    await expect(archiveP2PBeneficiaryAccount('account-1', '  Conta substituída  ')).resolves.toBeUndefined()
    expect(rpc).toHaveBeenCalledWith('admin_archive_p2p_beneficiary_account', {
      p_account_id: 'account-1',
      p_reason: 'Conta substituída',
    })

    await expect(archiveP2PBeneficiaryAccount('account-1', 'no')).rejects.toThrow('Indique um motivo entre 4 e 500 caracteres.')
    rpc.mockResolvedValueOnce({ data: null, error: new Error('P2P_ACCOUNT_HAS_OPEN_ORDERS') } as never)
    await expect(archiveP2PBeneficiaryAccount('account-1', 'Conta duplicada')).rejects.toThrow('P2P_ACCOUNT_HAS_OPEN_ORDERS')
  })
})
