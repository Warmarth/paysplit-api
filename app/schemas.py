import re
from typing import Annotated

from pydantic import AfterValidator, BaseModel, EmailStr, Field, StringConstraints, field_validator, model_validator

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Email = Annotated[EmailStr, AfterValidator(lambda v: v.lower())]
Code = Annotated[str, StringConstraints(pattern=r"^\d{6}$")]

PASSWORD_RULES = [
    "At least 10 characters",
    "At least one uppercase letter",
    "At least one lowercase letter",
    "At least one number",
]


def check_password(p: str) -> str:
    if not (10 <= len(p) <= 128 and re.search(r"[A-Z]", p) and re.search(r"[a-z]", p) and re.search(r"\d", p)):
        raise ValueError("Password must be 10-128 characters with an uppercase letter, a lowercase letter and a number")
    return p


class RegisterIn(BaseModel):
    first_name: Name
    last_name: Name
    email: Email
    password: str
    confirm_password: str

    _pw = field_validator("password")(check_password)

    @model_validator(mode="after")
    def passwords_match(self):
        if self.password != self.confirm_password:
            raise ValueError("Passwords do not match")
        return self


class VerifyEmailIn(BaseModel):
    email: Email
    code: Code


class EmailIn(BaseModel):
    email: Email


class LoginIn(BaseModel):
    email: Email
    password: str = Field(min_length=1, max_length=128)


class ResetPasswordIn(BaseModel):
    email: Email
    code: Code
    new_password: str
    confirm_password: str

    _pw = field_validator("new_password")(check_password)

    @model_validator(mode="after")
    def passwords_match(self):
        if self.new_password != self.confirm_password:
            raise ValueError("Passwords do not match")
        return self


class ChangePasswordIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str
    confirm_password: str

    _pw = field_validator("new_password")(check_password)

    @model_validator(mode="after")
    def passwords_match(self):
        if self.new_password != self.confirm_password:
            raise ValueError("Passwords do not match")
        return self
