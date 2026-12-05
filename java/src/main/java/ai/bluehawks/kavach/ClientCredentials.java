package ai.bluehawks.kavach;

import com.fasterxml.jackson.databind.JsonNode;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;

/**
 * OAuth 2.0 client credentials (client_secret_post). Caches the token and refreshes it
 * before it expires and after a 401. Errors never carry the secret or the token. Thread-safe.
 */
public final class ClientCredentials implements CredentialProvider {
    private final String tokenUrl, clientId, clientSecret, scope;
    private final Duration refreshMargin;
    private final HttpClient http;
    private String token;
    private Instant expiresAt = Instant.EPOCH;

    public ClientCredentials(String tokenUrl, String clientId, String clientSecret, String scope) {
        this(tokenUrl, clientId, clientSecret, scope, Duration.ofSeconds(30), HttpClient.newHttpClient());
    }

    /** {@code http} carries proxy and TLS settings for the token endpoint. */
    public ClientCredentials(String tokenUrl, String clientId, String clientSecret, String scope, Duration refreshMargin, HttpClient http) {
        this.tokenUrl = tokenUrl; this.clientId = clientId; this.clientSecret = clientSecret; this.scope = scope;
        this.refreshMargin = refreshMargin; this.http = http;
    }

    @Override public String toString() { return "ClientCredentials(" + tokenUrl + ", " + clientId + ")"; }

    @Override
    public synchronized String token(boolean forceRefresh) {
        if (!forceRefresh && token != null && Instant.now().plus(refreshMargin).isBefore(expiresAt)) return token;
        String form = "grant_type=client_credentials&client_id=" + Kavach.enc(clientId) + "&client_secret=" + Kavach.enc(clientSecret)
                + (scope == null || scope.isEmpty() ? "" : "&scope=" + Kavach.enc(scope));
        HttpResponse<String> res;
        try {
            res = http.send(HttpRequest.newBuilder(URI.create(tokenUrl))
                    .header("Content-Type", "application/x-www-form-urlencoded").header("Accept", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(form)).build(), HttpResponse.BodyHandlers.ofString());
        } catch (IOException e) {
            // The secret travels in the body, never the URL, so the message is safe.
            throw new KavachException.Connection("token request failed: " + e.getMessage());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new KavachException.Connection("interrupted");
        }
        JsonNode b;
        try { b = Kavach.JSON.readTree(res.body()); } catch (IOException e) { b = Kavach.JSON.createObjectNode(); }
        String rid = res.headers().firstValue("x-request-id").orElse(null);
        if (res.statusCode() >= 300 || !b.path("access_token").isTextual()) {
            String code = b.path("error").isTextual() ? b.path("error").asText() : "token_request_failed";
            throw new KavachException.Authentication("OAuth token request failed (" + res.statusCode() + "): " + code, res.statusCode(), code, null, rid);
        }
        token = b.path("access_token").asText();
        expiresAt = Instant.now().plusMillis((long) (b.path("expires_in").asDouble(3600) * 1000));
        return token;
    }
}
