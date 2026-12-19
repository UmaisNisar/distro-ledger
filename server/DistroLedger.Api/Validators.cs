using FluentValidation;

namespace DistroLedger.Api;

public class OnboardingRequestValidator : AbstractValidator<OnboardingRequest>
{
    public OnboardingRequestValidator()
    {
        RuleFor(x => x.Name).NotEmpty().MaximumLength(200);
        RuleFor(x => x.Slug).NotEmpty().MaximumLength(80)
            .Matches("^[a-z0-9-]+$")
            .WithMessage("Slug may contain only lowercase letters, numbers and hyphens.");
        RuleFor(x => x.Password).NotEmpty().MinimumLength(6).MaximumLength(200);
        RuleFor(x => x.ThemeColor).NotEmpty().Matches("^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$")
            .WithMessage("Theme color must be a hex value like #0A84FF.");
        RuleFor(x => x.CurrencyCode).NotEmpty().MaximumLength(8);
        RuleFor(x => x.CurrencySymbol).NotEmpty().MaximumLength(8);
        RuleFor(x => x.TaxIdLabel).NotEmpty().MaximumLength(40);
        RuleFor(x => x.InvoicePrefix).NotEmpty().MaximumLength(16);
    }
}

public class LoginRequestValidator : AbstractValidator<LoginRequest>
{
    public LoginRequestValidator()
    {
        RuleFor(x => x.Slug).NotEmpty();
        RuleFor(x => x.Password).NotEmpty();
    }
}

public class UpdateSettingsRequestValidator : AbstractValidator<UpdateSettingsRequest>
{
    public UpdateSettingsRequestValidator()
    {
        RuleFor(x => x.Name).NotEmpty().MaximumLength(200);
        RuleFor(x => x.ThemeColor).NotEmpty().Matches("^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$");
        RuleFor(x => x.CurrencyCode).NotEmpty().MaximumLength(8);
        RuleFor(x => x.CurrencySymbol).NotEmpty().MaximumLength(8);
        RuleFor(x => x.TaxIdLabel).NotEmpty().MaximumLength(40);
        RuleFor(x => x.InvoicePrefix).NotEmpty().MaximumLength(16);
    }
}

public class CustomerRequestValidator : AbstractValidator<CustomerRequest>
{
    public CustomerRequestValidator()
    {
        RuleFor(x => x.Name).NotEmpty().MaximumLength(300);
        RuleFor(x => x.Phone).MaximumLength(40);
        RuleFor(x => x.City).MaximumLength(120);
    }
}

public class SaleRequestValidator : AbstractValidator<SaleRequest>
{
    public SaleRequestValidator()
    {
        RuleFor(x => x.CustomerId).NotEmpty();
        RuleFor(x => x.Amount).GreaterThan(0);
        RuleFor(x => x.AmountPaid).GreaterThanOrEqualTo(0)
            .LessThanOrEqualTo(x => x.Amount)
            .WithMessage("Amount paid cannot exceed the invoice amount.");
        RuleFor(x => x.Date).NotEmpty();
        RuleFor(x => x.Notes).MaximumLength(1000);
    }
}

// ---------- Admin ----------
public class AdminUpdateCompanyRequestValidator : AbstractValidator<AdminUpdateCompanyRequest>
{
    public AdminUpdateCompanyRequestValidator()
    {
        RuleFor(x => x.Name).NotEmpty().MaximumLength(200);
        RuleFor(x => x.Slug).NotEmpty().MaximumLength(80)
            .Matches("^[a-z0-9-]+$")
            .WithMessage("Handle may contain only lowercase letters, numbers and hyphens.");
        RuleFor(x => x.ThemeColor).NotEmpty().Matches("^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$")
            .WithMessage("Theme color must be a hex value like #0A84FF.");
        RuleFor(x => x.CurrencyCode).NotEmpty().MaximumLength(8);
        RuleFor(x => x.CurrencySymbol).NotEmpty().MaximumLength(8);
        RuleFor(x => x.TaxIdLabel).NotEmpty().MaximumLength(40);
        RuleFor(x => x.InvoicePrefix).NotEmpty().MaximumLength(16);
        RuleFor(x => x.Address).MaximumLength(500);
        RuleFor(x => x.Phone).MaximumLength(40);
        RuleFor(x => x.City).MaximumLength(120);
    }
}

public class CreateCompanyRequestValidator : AbstractValidator<CreateCompanyRequest>
{
    public CreateCompanyRequestValidator()
    {
        // Same limits as onboarding and the admin edit form, checked on the values the endpoint
        // stores (trimmed; handle lower-cased). Optional fields fall back to defaults when blank.
        RuleFor(x => (x.Name ?? "").Trim()).NotEmpty().MaximumLength(200)
            .OverridePropertyName(nameof(CreateCompanyRequest.Name));
        RuleFor(x => (x.Slug ?? "").Trim().ToLowerInvariant()).NotEmpty().MaximumLength(80)
            .Matches("^[a-z0-9-]+$")
            .WithMessage("Handle may contain only lowercase letters, numbers and hyphens.")
            .OverridePropertyName(nameof(CreateCompanyRequest.Slug)).WithName("Handle");
        // Length counted without edge spaces; the password itself is stored exactly as sent.
        RuleFor(x => x.Password!.Trim()).MinimumLength(8)
            .OverridePropertyName(nameof(CreateCompanyRequest.Password))
            .When(x => !string.IsNullOrWhiteSpace(x.Password));
        RuleFor(x => x.Password).MaximumLength(200);
        RuleFor(x => x.ThemeColor!.Trim()).Matches("^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$")
            .WithMessage("Theme color must be a hex value like #17613F.")
            .OverridePropertyName(nameof(CreateCompanyRequest.ThemeColor))
            .When(x => !string.IsNullOrWhiteSpace(x.ThemeColor));
        RuleFor(x => x.CurrencyCode).MaximumLength(8);
        RuleFor(x => x.CurrencySymbol).MaximumLength(8);
        RuleFor(x => x.TaxIdLabel).MaximumLength(40);
        RuleFor(x => x.InvoicePrefix).MaximumLength(16);
        RuleFor(x => x.Address).MaximumLength(500);
        RuleFor(x => x.Phone).MaximumLength(40);
        RuleFor(x => x.City).MaximumLength(120);
    }
}

public class ResetPasswordRequestValidator : AbstractValidator<ResetPasswordRequest>
{
    public ResetPasswordRequestValidator()
    {
        // Length counted without edge spaces; the password itself is stored exactly as sent
        // (logins do not trim). All spaces counts as blank, i.e. generate one.
        RuleFor(x => x.Password!.Trim()).MinimumLength(8)
            .OverridePropertyName(nameof(ResetPasswordRequest.Password))
            .When(x => !string.IsNullOrWhiteSpace(x.Password));
        RuleFor(x => x.Password).MaximumLength(200);
    }
}

public class CreateAdminRequestValidator : AbstractValidator<CreateAdminRequest>
{
    public CreateAdminRequestValidator()
    {
        RuleFor(x => x.Username).NotEmpty().MaximumLength(80)
            .Matches("^[A-Za-z0-9._@-]+$")
            .WithMessage("Username may contain only letters, numbers, '.', '_', '@' and '-'.");
        // Length counted without edge spaces; the password itself is stored exactly as sent.
        RuleFor(x => x.Password!.Trim()).MinimumLength(10)
            .OverridePropertyName(nameof(CreateAdminRequest.Password))
            .When(x => !string.IsNullOrWhiteSpace(x.Password));
        RuleFor(x => x.Password).MaximumLength(200);
    }
}

public class ChangePasswordRequestValidator : AbstractValidator<ChangePasswordRequest>
{
    public ChangePasswordRequestValidator()
    {
        RuleFor(x => x.CurrentPassword).NotEmpty();
        // Length counted without edge spaces (so all spaces is rejected); the password itself is
        // stored exactly as sent, because logins do not trim.
        RuleFor(x => (x.NewPassword ?? "").Trim()).MinimumLength(10)
            .WithMessage("New password must be at least 10 characters (not counting spaces at the ends).")
            .OverridePropertyName(nameof(ChangePasswordRequest.NewPassword));
        RuleFor(x => x.NewPassword).MaximumLength(200).WithMessage("New password must be at most 200 characters.");
    }
}
