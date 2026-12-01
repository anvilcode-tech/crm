//! The error of an admin route: a status and a message, answered as `{ "error": "<message>" }` (the contract of the Hono prototype).
use axum::{
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};

#[derive(Debug)]
pub struct ApiError {
    pub status: StatusCode,
    pub message: String,
}

pub type ApiResult<T = Response> = std::result::Result<T, ApiError>;

impl ApiError {
    pub fn new(status: u16, message: impl Into<String>) -> Self {
        Self { status: StatusCode::from_u16(status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR), message: message.into() }
    }
    pub fn unauthorized() -> Self {
        Self::new(401, "unauthorized")
    }
    pub fn forbidden(permission: &str) -> Self {
        Self::new(403, format!("forbidden: {permission}"))
    }
    pub fn bad(message: impl Into<String>) -> Self {
        Self::new(400, message)
    }
    pub fn not_found(what: &str, id: &str) -> Self {
        Self::new(404, format!("not found: {what} {id}"))
    }
    pub fn exists(what: &str, name: &str) -> Self {
        Self::new(409, format!("already exists: {what} {name}"))
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.status, Json(serde_json::json!({ "error": self.message }))).into_response()
    }
}

impl From<sea_orm::DbErr> for ApiError {
    fn from(e: sea_orm::DbErr) -> Self {
        tracing::error!(error = %e, "admin: database error");
        Self::new(500, "database error")
    }
}

impl From<loco_rs::Error> for ApiError {
    fn from(e: loco_rs::Error) -> Self {
        tracing::error!(error = %e, "admin: error");
        Self::new(500, "internal error")
    }
}
