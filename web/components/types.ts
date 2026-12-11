export type Txn = {
  id: string; reference: string; type: string; status: string; display_status: string; amount_minor: number; fee_minor: number;
  description: string | null; created_at: string; source: string; destination: string; direction: "IN" | "OUT";
  receipt_available: boolean; failure_reason: string | null; provider_ref: string | null; is_test: boolean;
  execution_id: string | null; rule_id: string | null; rule_name: string | null; wallet_id: string | null; beneficiary_id: string | null;
};
export type RuleRef = { id: string; name: string; method: string; value: number; priority: number; status: string } | null;
export type Wallet = { id: string; name: string; category: string; description: string | null; target_minor: number | null; balance_minor: number;
  progress_bp: number | null; total_allocated_minor: number; total_moved_to_salary_minor: number; pending_minor: number; created_at: string; rule: RuleRef };
export type Beneficiary = { id: string; name: string; category: string; bank_code: string; bank_name: string; account_number_masked: string;
  account_name: string | null; account_name_verified: boolean; narration: string | null; payout_ready: boolean; created_at: string; rule: RuleRef };
export type Rule = { id: string; name: string; method: "FIXED" | "PERCENTAGE"; value: number; priority: number; status: string; created_at: string;
  destination_type: "WALLET" | "BENEFICIARY"; destination_id: string; destination_name: string; destination_category: string; blocked_reason: string | null };
export type ExecItem = { rule_id: string; rule_name: string; destination_type: string; destination_name: string; method: string; value: number;
  priority: number; requested_minor: number; available_minor: number; allocated_minor: number; status: string; reason: string | null; transaction_id: string | null };
export type Execution = { id: string; trigger: string; status: string; salary_minor: number; allocated_minor: number; remaining_minor: number | null;
  created_at: string; completed_at: string | null; salary_txn_id: string; to_wallets: number; to_beneficiaries: number; items?: ExecItem[] };
