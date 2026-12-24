---
title: Single sign-on with OpenID Connect (Keycloak)
description: Let singers log in to Ultrastar Wingman through Keycloak or another OpenID Connect provider. Set the redirect address, issuer, and client ID.
---

# Single sign-on with OpenID Connect (Keycloak)

Ultrastar Wingman can log singers in through any OpenID Connect provider that
supports PKCE, such as Keycloak. The login form gets a second button, and
accounts with a Wingman password keep working beside it.

Who can do this: administrators.
{ .who }

!!! warning
    The first account ever created becomes the administrator, and a single
    sign-on login counts. Create your own account before you turn this on.

## Register Wingman at the provider

1. Create a client for the authorization code flow with PKCE.
2. Register one redirect address, without a wildcard: the address your singers
   open, plus `/api/v1/auth/oidc/callback`.
3. Leave the client public, or note its secret.

!!! example "The redirect address"
    Your guests open Wingman at `http://192.168.1.50:8080`. Then the redirect
    address is `http://192.168.1.50:8080/api/v1/auth/oidc/callback`.

If Wingman runs behind a reverse proxy, read the block at the end of this page
first.

## Fill in the settings

1. Open **User** > **Settings** and the **Single sign-on** group.
2. Fill in the settings below.
3. Turn **Offer single sign-on** on.

| Setting | What it does | Default |
|---|---|---|
| **Provider address** | The provider's issuer URL, such as `https://keycloak.example/realms/party`. Wingman reads the rest from its `/.well-known/openid-configuration` | empty |
| **Client ID** | The client you registered | empty |
| **Client secret** | The client's secret. Leave it empty for a public client | empty |
| **Login button name** | The name on the button, after *Sign in with* | `SSO` |
| **Scopes** (behind **Advanced**) | What Wingman asks the provider for. Add `email` if your provider sends neither a username nor a name | `openid profile` |

The button appears under the login form once the switch is on and the provider
address and the client ID are filled in.

## What a singer sees

1. They open the **User** tab, tap the button, and log in at the provider.
2. The first time, they pick the name they sing under and tap **Create
   account**. Wingman proposes one.
3. From then on the button logs them straight in.

Picking the name of a guest player takes over that player with every score, the
same as [registering](index.md#keep-the-scores-you-sang-as-a-guest) does. The
name then stays, even when somebody is renamed at the provider.

The account is in **User** alone. Groups from the provider do not reach Wingman,
so [put the account in a group](groups.md#put-somebody-in-a-group) by hand. The
password lives at the provider, and Wingman has none to forget.

## When a login does not work

| What you read | What to do |
|---|---|
| *Single sign-on is switched off. Log in with a name instead.* | Turn **Offer single sign-on** back on |
| *The login provider refused the login.* | Check the account at the provider |
| *That login came back incomplete. Try again.* | Start again from the button |
| *That login took too long or was already used. Try again.* | Finish within 10 minutes, in the browser that started |
| *Wingman could not reach the login provider. Ask the host to check the single sign-on settings.* | Check **Provider address** and the network |
| *The login provider did not finish the login. Try again.* | Check **Client ID** and the secret |
| *The login provider's answer could not be trusted, so nobody was logged in.* | Check that the client ID matches the one the token is for |
| *The login did not work. Try again.* | Read the Wingman console for the reason |
| *That login took too long or was already finished. Try again.* | Pick the name within 10 minutes, in the browser that started |
| *That name is taken. Pick another one.* | Type a name nobody in Wingman holds |
| *Could not finish the login.* | Tap **Create account** again. Read the Wingman console if it keeps happening |

??? note "Behind a reverse proxy, and pictures from the provider"
    **Reverse proxy with https.** The redirect address starts with `https://`
    and names the proxy, such as
    `https://karaoke.example.org/api/v1/auth/oidc/callback`. The proxy has to
    pass two headers on, or the provider refuses the redirect address. For
    nginx:

    ```nginx
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    ```

    Wingman believes these headers from any address. To believe your proxy
    alone, set the environment variable `FORWARDED_ALLOW_IPS` to its address
    before you start Wingman.

    **Pictures.** If the provider has a picture of the singer, every login makes
    it the player's picture. A picture uploaded in Wingman wins, and no later
    login replaces it. The provider's picture has to be a jpeg, png, or webp of
    at most 5 MB. A picture that fails never stops the login, and the console
    says why.
