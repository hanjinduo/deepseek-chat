from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    deepseek_api_key: str = ""
    deepseek_base_url: str = "https://api.deepseek.com"
    jwt_secret: str = "dev-secret-change-me"
    database_url: str = (
        "mysql+pymysql://deepseek:deepseek@localhost:3306/deepseek_chat?charset=utf8mb4"
    )
    jwt_expire_days: int = 7

    model_config = SettingsConfigDict(
        env_file=".env", env_file_encoding="utf-8", extra="ignore"
    )


settings = Settings()
