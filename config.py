from pydantic_settings import BaseSettings, SettingsConfigDict
from pydantic import Field

class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        extra="ignore"
    )

    GROQ_API_KEY: str = Field(default="")
    GROQ_MODEL_ROUTER: str = Field(default="openai/gpt-oss-20b")
    GROQ_MODEL_GENERATOR: str = Field(default="openai/gpt-oss-120b")
    CHROMA_PERSIST_DIRECTORY: str = Field(default="chroma_db")
    CHROMA_COLLECTION_NAME: str = Field(default="nexus_knowledge_base")
    EMBEDDING_MODEL: str = Field(default="all-MiniLM-L6-v2")
    SQLITE_DB_PATH: str = Field(default="data/nexus_structured.db")
    BM25_INDEX_PATH: str = Field(default="data/bm25_index.pkl")
    RERANKER_MODEL: str = Field(default="ms-marco-MiniLM-L-12-v2")

    # Langfuse Cloud Observability
    LANGFUSE_PUBLIC_KEY: str = Field(default="")
    LANGFUSE_SECRET_KEY: str = Field(default="")
    LANGFUSE_BASE_URL: str = Field(default="https://cloud.langfuse.com")

    # Redis Semantic Cache
    REDIS_URL: str = Field(default="redis://localhost:6379/0")
    SEMANTIC_CACHE_TTL: int = Field(default=86400)
    SEMANTIC_CACHE_THRESHOLD: float = Field(default=0.92)

    # FinOps & Resilience
    DAILY_ORG_TOKEN_LIMIT: int = Field(default=250000)

    # Authentication & CORS
    JWT_SECRET_KEY: str = Field(default="nexus-rag-production-jwt-secret-key-2026-change-me")
    FRONTEND_URL: str = Field(default="https://nexus-rag-control-plane.vercel.app")

settings = Settings()
