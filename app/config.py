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
    resend_api_key: str = ""
    email_from: str = "PaySplit <onboarding@resend.dev>"


settings = Settings()
