package ai.bluehawks.kavach;

/** Supplies the bearer token for each request. {@code forceRefresh} is set once after a 401. */
@FunctionalInterface
public interface CredentialProvider {
    String token(boolean forceRefresh);

    /** The default: a fixed API key ({@code bsk_…}). */
    static CredentialProvider apiKey(String key) {
        return new CredentialProvider() {
            @Override public String token(boolean forceRefresh) { return key; }
            @Override public String toString() { return "ApiKey(***)"; }
        };
    }
}
