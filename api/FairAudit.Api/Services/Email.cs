using System.Collections.Concurrent;
using MailKit.Net.Smtp;
using MailKit.Security;
using MimeKit;

namespace FairAudit.Api.Services;

public record EmailMessage(string To, string Subject, string TextBody);

public interface IEmailSender
{
    Task SendAsync(EmailMessage message, CancellationToken ct = default);
}

public class EmailOptions
{
    /// <summary>"DevSink" (writes to disk, sends nothing) or "Smtp".</summary>
    public string Provider { get; set; } = "DevSink";
    public string From { get; set; } = "FairAudit <no-reply@localhost>";
    public string DevSinkDir { get; set; } = "";
    public SmtpOptions Smtp { get; set; } = new();
}

public class SmtpOptions
{
    public string Host { get; set; } = "";
    public int Port { get; set; } = 587;
    public string User { get; set; } = "";
    public string Password { get; set; } = "";   // supply via environment / secret store only
    public bool UseStartTls { get; set; } = true;
}

/// <summary>
/// Development / test adapter: no network. Keeps messages in memory (for tests) and writes them to a
/// git-ignored folder so a developer can open invitation / reset links. Do not use in production.
/// </summary>
public class DevEmailSink(Microsoft.Extensions.Options.IOptions<EmailOptions> options, ILogger<DevEmailSink> log) : IEmailSender
{
    public static readonly ConcurrentQueue<EmailMessage> Outbox = new();

    public static EmailMessage? Latest(string to, string subjectContains) =>
        Outbox.Reverse().FirstOrDefault(m => m.To.Equals(to, StringComparison.OrdinalIgnoreCase) && m.Subject.Contains(subjectContains, StringComparison.OrdinalIgnoreCase));

    public async Task SendAsync(EmailMessage message, CancellationToken ct = default)
    {
        Outbox.Enqueue(message);
        while (Outbox.Count > 500) Outbox.TryDequeue(out _);
        var dir = options.Value.DevSinkDir;
        if (string.IsNullOrWhiteSpace(dir)) return;
        Directory.CreateDirectory(dir);
        var safeTo = new string(message.To.Where(c => char.IsLetterOrDigit(c) || c is '@' or '.' or '-').ToArray());
        var file = Path.Combine(dir, $"{DateTime.UtcNow:yyyyMMddHHmmssfff}-{safeTo}.txt");
        await File.WriteAllTextAsync(file, $"To: {message.To}\nSubject: {message.Subject}\n\n{message.TextBody}\n", ct);
        log.LogInformation("DEV email written to {File} (nothing was sent)", file);
    }
}

public class SmtpEmailSender(Microsoft.Extensions.Options.IOptions<EmailOptions> options) : IEmailSender
{
    public async Task SendAsync(EmailMessage message, CancellationToken ct = default)
    {
        var o = options.Value;
        var mime = new MimeMessage();
        mime.From.Add(MailboxAddress.Parse(o.From));
        mime.To.Add(MailboxAddress.Parse(message.To));
        mime.Subject = message.Subject;
        mime.Body = new TextPart("plain") { Text = message.TextBody };
        using var client = new SmtpClient();
        await client.ConnectAsync(o.Smtp.Host, o.Smtp.Port, o.Smtp.UseStartTls ? SecureSocketOptions.StartTls : SecureSocketOptions.Auto, ct);
        if (!string.IsNullOrEmpty(o.Smtp.User)) await client.AuthenticateAsync(o.Smtp.User, o.Smtp.Password, ct);
        await client.SendAsync(mime, ct);
        await client.DisconnectAsync(true, ct);
    }
}
