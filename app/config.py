from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str
    jwt_secret: str
    jwt_ttl_minutes: int = 60
    app_env: str = "dev"  # dev | test | prod
    frontend_origin: str = "http://localhost:3000"
    cookie_secure: bool = False
    cookie_samesite: str = "lax"
    paystack_secret_key: str = ""
    paystack_dva_bank: str = "test-bank"   # "wema-bank" / "titan-paystack" in live mode
    test_mode_fallbacks: bool = True       # sandbox only: see provisioning + beneficiaries
    payment_provider: str = "paystack"     # paystack | monnify (salary accounts)
    api_public_url: str = "http://localhost:8000"
    sentry_dsn: str = ""
    cron_secret: str = ""
    run_jobs: bool = True                  # background scheduler thread (off in tests)
    monnify_api_key: str = ""
    monnify_secret_key: str = ""
    monnify_contract_code: str = ""
    monnify_base_url: str = "https://sandbox.monnify.com"
    dojah_app_id: str = ""
    dojah_secret_key: str = ""
    dojah_base_url: str = "https://sandbox.dojah.io"
    kyc_selfie_threshold: int = 90   # Dojah's default; 50-100
    kyc_min_liveness: int = 70
    kyc_name_match: bool = True      # registered name must appear on the BVN/NIN record
    brevo_api_key: str = ""
    resend_api_key: str = ""
    email_from: str = "PaySplit <onboarding@resend.dev>"


settings = Settings()
