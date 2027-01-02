from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, EmailStr, Field, field_validator


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


def _url(v: str) -> str:
    if not v:
        return v
    if "://" not in v:
        v = "https://" + v
    if not v.lower().startswith(("https://", "http://")) or " " in v:
        raise ValueError("must be a web address")
    return v


Url = Annotated[str, Field(max_length=2000), AfterValidator(_url)]
Line = Annotated[str, Field(max_length=300)]
Text = Annotated[str, Field(max_length=3000)]


class Personal(Model):
    name: Line = ""
    email: EmailStr | Literal[""] = ""
    phone: str = Field("", pattern=r"^$|^[+\d][\d\s()\-]{6,20}$")
    city: Line = ""


class Education(Model):
    degree: Line = ""
    institution: Line = ""
    location: Line = ""
    grade: Line = ""
    start: Line = ""
    end: Line = ""


class Experience(Model):
    kind: Literal["employment", "internship", "research"] = "employment"
    title: Line = ""
    company: Line = ""
    location: Line = ""
    about: Line = ""
    start: Line = ""
    end: Line = ""
    bullets: list[Text] = []


class Project(Model):
    name: Line = ""
    date: Line = ""
    tech: list[Line] = []
    links: list[Url] = []
    bullets: list[Text] = []


class SkillGroup(Model):
    category: Line = ""
    items: list[Line] = []


class Track(Model):
    """One way of presenting yourself, usually one uploaded resume (for example ML or Software)."""
    name: Line = ""
    summary: Text = ""
    skills: list[SkillGroup] = []
    experience: list[Experience] = []
    projects: list[Project] = []


class Certification(Model):
    name: Line = ""
    issuer: Line = ""
    date: Line = ""


class Achievement(Model):
    title: Line = ""
    detail: Text = ""


class Leadership(Model):
    role: Line = ""
    organisation: Line = ""
    start: Line = ""
    end: Line = ""
    detail: Text = ""


class Links(Model):
    github: Url = ""
    linkedin: Url = ""
    portfolio: Url = ""
    other: list[Url] = []


WorkMode = Literal["remote", "hybrid", "office"]


class Preferences(Model):
    target_roles: list[Line] = Field([], max_length=3)
    cities: list[Line] = []
    work_modes: list[WorkMode] = []
    skip_companies: list[Line] = []
    skip_title_words: list[Line] = []

    @field_validator("target_roles", "cities", "skip_companies", "skip_title_words")
    @classmethod
    def no_blanks(cls, v):
        return [x for x in v if x]


class Compensation(Model):
    """Lakhs per annum. None means the user hasn't told us."""
    is_fresher: bool | None = None
    current_lpa: float | None = Field(None, ge=0, le=1000)
    current_breakup: Line = ""
    expected_lpa: float | None = Field(None, ge=0, le=1000)
    minimum_lpa: float | None = Field(None, ge=0, le=1000)


class Notice(Model):
    days: int | None = Field(None, ge=0, le=365)
    serving: bool | None = None
    buyout: bool | None = None
    earliest_joining: Line = ""


class Relocation(Model):
    willing: bool | None = None
    cities: list[Line] = []


class Profile(Model):
    personal: Personal = Personal()
    tracks: list[Track] = Field([], max_length=5)
    total_experience_months: int | None = Field(None, ge=0, le=720)
    education: list[Education] = []
    certifications: list[Certification] = []
    achievements: list[Achievement] = []
    leadership: list[Leadership] = []
    publications: list[Text] = []
    links: Links = Links()
    preferences: Preferences = Preferences()
    compensation: Compensation = Compensation()
    notice: Notice = Notice()
    relocation: Relocation = Relocation()
    work_authorization: Text = ""
    reason_for_leaving: Text = ""


class ProfileView(Profile):
    """The profile as seen through one track, with what that track lacks filled in from the others."""
    track: Line = ""
    summary: Text = ""
    skills: list[SkillGroup] = []
    experience: list[Experience] = []
    projects: list[Project] = []


class AutomationPrefs(Model):
    """What the engine may do. Submitting always needs an approved review card as well."""
    read_gmail: bool = True
    fill_forms: bool = True
    submit_approved: bool = True
    daily_run: bool = True
    daily_time: str = Field("08:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    auto_prepare: bool = True
    auto_min_score: float = Field(60, ge=0, le=100)
    auto_fill: bool = True


class ScoringPrefs(Model):
    skills: float = Field(40, ge=0, le=100)
    experience: float = Field(20, ge=0, le=100)
    location: float = Field(15, ge=0, le=100)
    freshness: float = Field(15, ge=0, le=100)
    salary: float = Field(10, ge=0, le=100)
    max_age_days: int = Field(90, ge=1, le=365)
    experience_tolerance_years: float = Field(1, ge=0, le=10)
    daily_prepare_limit: int = Field(5, ge=1, le=50)

    @property
    def total(self) -> float:
        return self.skills + self.experience + self.location + self.freshness + self.salary
