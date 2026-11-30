"use server";
import { updateTag } from "next/cache";
import { gql } from "graphql-request";
import { openfrontClient } from "@/features/storefront/lib/config";
import { redirect } from "next/navigation";
import {
  getAuthHeaders,
  removeAuthToken,
  removeCartId,
  setAuthToken,
  setCartProof,
} from "@/features/storefront/lib/data/cookies";
import { cache } from "react";

export async function getUser() {
  try {
    const headers = await getAuthHeaders();
    const { authenticatedItem } = await openfrontClient.request(
      gql`
        query GetAuthenticatedItem {
          authenticatedItem {
            ... on User {
              id
              email
              firstName
              lastName
              phone
              tokenGeneratedAt
              billingAddress {
                id
                firstName
                lastName
                company
                address1
                address2
                city
                province
                postalCode
                country {
                  id
                  iso2
                  name
                }
                phone
              }
              addresses(orderBy: [{ isBilling: desc }]) {
                id
                firstName
                lastName
                company
                address1
                address2
                city
                province
                postalCode
                country {
                  id
                  iso2
                  name
                }
                phone
                isBilling
              }
            }
          }
        }
      `,
      {},
      headers
    );
    return authenticatedItem;
  } catch (error) {
    return null;
  }
}

export async function authenticate({ email, password }: { email: string, password: string }) {
  const headers = await getAuthHeaders();
  const { authenticateUserWithPassword } = await openfrontClient.request(
    gql`
      mutation Authenticate($email: String!, $password: String!) {
        authenticateUserWithPassword(email: $email, password: $password) {
          ... on UserAuthenticationWithPasswordSuccess {
            item {
              id
            }
          }
          ... on UserAuthenticationWithPasswordFailure {
            message
          }
        }
      }
    `,
    { email, password },
    headers
  );

  if (
    authenticateUserWithPassword.__typename ===
    "UserAuthenticationWithPasswordFailure"
  ) {
    throw new Error(authenticateUserWithPassword.message);
  }

  return true;
}

export const getUserWithOrders = cache(async function () {
  // Parallel account slots are rendered together. Do not invoke the protected
  // orders resolver for the unauthenticated login slot.
  const user = await getUser();
  if (!user?.id) return null;

  const headers = await getAuthHeaders();
  const { orders } = await openfrontClient.request(
    gql`
      query GetCustomerOrders {
        orders: getCustomerOrders
      }
    `,
    {},
    headers
  );

  return { ...user, orders };
});

export const getUserAddresses = cache(async function () {
  const headers = await getAuthHeaders();
  const { authenticatedItem } = await openfrontClient.request(
    gql`
      query GetUserAddresses {
        authenticatedItem {
          ... on User {
            id
            email
            firstName
            lastName
            phone
            billingAddress {
              firstName
              lastName
              company
              address1
              address2
              city
              province
              postalCode
              country {
                id
                iso2
              }
              phone
            }
            addresses {
              id
              firstName
              lastName
              company
              address1
              address2
              city
              province
              postalCode
              country {
                id
                iso2
              }
              phone
            }
          }
        }
      }
    `,
    {},
    headers
  );

  return authenticatedItem;
});

export async function signUp(_currentState: any, formData: FormData) {
  const customer = {
    email: formData.get("email"),
    password: formData.get("password"),
    firstName: formData.get("first_name"),
    lastName: formData.get("last_name"),
    phone: formData.get("phone"),
  };

  try {
    // First create the user
    const { createUser } = await openfrontClient.request(
      gql`
        mutation CreateUser($data: UserCreateInput!) {
          createUser(data: $data) {
            id
            email
          }
        }
      `,
      {
        data: {
          email: customer.email,
          password: customer.password,
          name: `${customer.firstName} ${customer.lastName}`,
          phone: customer.phone,
          hasAccount: true,
        },
      }
    );

    if (!createUser?.id) {
      return "Failed to create account";
    }

    // Then authenticate them
    const { authenticateUserWithPassword } = await openfrontClient.request(
      gql`
        mutation SignIn($email: String!, $password: String!) {
          authenticateUserWithPassword(email: $email, password: $password) {
            ... on UserAuthenticationWithPasswordSuccess {
              sessionToken
              item {
                id
              }
            }
            ... on UserAuthenticationWithPasswordFailure {
              message
              __typename
            }
          }
        }
      `,
      {
        email: customer.email,
        password: customer.password,
      }
    );

    // Check for authentication failure
    if (authenticateUserWithPassword.__typename === "UserAuthenticationWithPasswordFailure") {
      return authenticateUserWithPassword.message;
    }

    // Only set auth token if authentication was successful
    if (authenticateUserWithPassword.sessionToken) {
      await setAuthToken(authenticateUserWithPassword.sessionToken);

      updateTag("customer");
      return null; // Success case returns null (no error)
    }

    return "An unexpected error occurred during sign up";
  } catch (error) {

    // Handle specific error cases
    if (error instanceof Error && error.message.includes("Unique constraint failed on the fields: (`email`)")) {
      return "An account with this email already exists";
    }
    return "Account creation failed";
  }
}

export async function login(_currentState: any, formData: FormData) {
  const email = formData.get("email");
  const password = formData.get("password");

  try {
    const headers = await getAuthHeaders();
    const { authenticateUserWithPassword } = await openfrontClient.request(
      gql`
        mutation AuthenticateUser($email: String!, $password: String!) {
          authenticateUserWithPassword(email: $email, password: $password) {
            ... on UserAuthenticationWithPasswordSuccess {
              sessionToken
              item {
                id
                email
                activeCartId
              }
            }
            ... on UserAuthenticationWithPasswordFailure {
              message
              __typename
            }
          }
        }
      `,
      { email, password },
      headers
    );

    // Check for authentication failure
    if (authenticateUserWithPassword.__typename === "UserAuthenticationWithPasswordFailure") {
      // Keystone's message is "Authentication failed."; say what it means.
      return "That email and password don't match. Try again or reset your password.";
    }

    // Only set auth token and cart if authentication was successful
    if (authenticateUserWithPassword.sessionToken) {
      await setAuthToken(authenticateUserWithPassword.sessionToken);

      const activeCartId = authenticateUserWithPassword.item?.activeCartId;
      if (activeCartId) {
        const { createActiveCartProof } = await openfrontClient.request(
          gql`mutation CreateActiveCartProof($cartId: ID!) { createActiveCartProof(cartId: $cartId) }`,
          { cartId: activeCartId },
          { authorization: `Bearer ${authenticateUserWithPassword.sessionToken}` },
        );
        await setCartProof(createActiveCartProof);
      }

      updateTag("customer");
      return null; // Success case returns null (no error)
    }

    return "An unexpected error occurred";
  } catch (error) {
    return "Sign-in failed";
  }
}

export async function signOut(countryCode: string) {
  try {
    const headers = await getAuthHeaders();

    await openfrontClient.request(
      gql`
        mutation EndSession {
          endSession
        }
      `,
      {},
      headers
    );

    // A signed-in cart proof cannot authorize the now-anonymous browser. Clear
    // it with the session; login will restore the user's active cart proof.
    await removeAuthToken();
    await removeCartId();
    updateTag("auth");
    updateTag("customer");
    redirect(`/${countryCode}/account`);
  } catch (error) {
    // Local credentials have already been cleared.
  }
}

export async function updateCustomerEmail(prevState: any, formData: FormData) {
  try {
    const headers = await getAuthHeaders();

    await openfrontClient.request(
      gql`
        mutation UpdateUser($data: UserUpdateProfileInput!) {
          updateActiveUser(data: $data) {
            id
            email
          }
        }
      `,
      {
        data: {
          email: formData.get("email"),
        },
      },
      headers
    );
    updateTag("customer");
    return { success: true, error: null };
  } catch (error) {
    return { success: false, error: "Account update failed" };
  }
}

export async function updateCustomerName(prevState: any, formData: FormData) {
  try {
    const headers = await getAuthHeaders();

    await openfrontClient.request(
      gql`
        mutation UpdateUser($data: UserUpdateProfileInput!) {
          updateActiveUser(data: $data) {
            id
            name
          }
        }
      `,
      {
        data: {
          name: formData.get("firstName") + " " + formData.get("lastName"),
        },
      },
      headers
    );
    updateTag("customer");
    return { success: true, error: null };
  } catch (error) {
    return { success: false, error: "Account update failed" };
  }
}

export async function updateCustomerPassword(prevState: any, formData: FormData) {
  try {
    const headers = await getAuthHeaders();

    await openfrontClient.request(
      gql`
        mutation UpdatePassword(
          $oldPassword: String!
          $newPassword: String!
          $confirmPassword: String!
        ) {
          updateActiveUserPassword(
            oldPassword: $oldPassword
            newPassword: $newPassword
            confirmPassword: $confirmPassword
          ) {
            id
          }
        }
      `,
      {
        oldPassword: formData.get("oldPassword"),
        newPassword: formData.get("newPassword"),
        confirmPassword: formData.get("confirmPassword"),
      },
      headers
    );

    updateTag("customer");
    return { success: true, error: null };
  } catch (error) {
    // Extract just the error message from the GraphQL error
    const message =
      (error instanceof Error && (error as any).response?.errors?.[0]?.extensions?.originalError?.message) ||
      "An error occurred";
    return { success: false, error: message };
  }
}

export async function updateCustomerPhone(prevState: any, formData: FormData) {
  try {
    const headers = await getAuthHeaders();

    await openfrontClient.request(
      gql`
        mutation UpdateUser($data: UserUpdateProfileInput!) {
          updateActiveUser(data: $data) {
            id
            phone
          }
        }
      `,
      {
        data: {
          phone: formData.get("phone"),
        },
      },
      headers
    );
    updateTag("customer");
    return { success: true, error: null };
  } catch (error) {
    return { success: false, error: "Account update failed" };
  }
}

export async function createCustomerAddress(prevState: any, formData: FormData) {
  try {
    const headers = await getAuthHeaders();
    const addressData = {
      firstName: formData.get("first_name"),
      lastName: formData.get("last_name"),
      company: formData.get("company"),
      address1: formData.get("address_1"),
      address2: formData.get("address_2"),
      city: formData.get("city"),
      province: formData.get("province"),
      postalCode: formData.get("postal_code"),
      country: {
        connect: {
          iso2: formData.get("country_code")
        }
      },
      phone: formData.get("phone"),
      isBilling: formData.get("is_billing") === "true"
    };

    await openfrontClient.request(
      gql`
        mutation CreateAddress($data: AddressCreateInput!) {
          createActiveUserAddress(data: $data) {
            id
            addresses {
              id
              isBilling
            }
          }
        }
      `,
      {
        data: addressData
      },
      headers
    );
    updateTag("customer");
    return { success: true, error: null };
  } catch (error) {
    return { success: false, error: "Account update failed" };
  }
}

export async function updateCustomerAddress(prevState: any, formData: FormData) {
  try {
    const headers = await getAuthHeaders();
    const addressData = {
      firstName: formData.get("first_name"),
      lastName: formData.get("last_name"),
      company: formData.get("company"),
      address1: formData.get("address_1"),
      address2: formData.get("address_2"),
      city: formData.get("city"),
      province: formData.get("province"),
      postalCode: formData.get("postal_code"),
      country: { connect: { iso2: formData.get("country_code") } },
      phone: formData.get("phone"),
      isBilling: formData.get("is_billing") === "true"
    };

    await openfrontClient.request(
      gql`
        mutation UpdateAddress($where: AddressWhereUniqueInput!, $data: AddressUpdateInput!) {
          updateActiveUserAddress(where: $where, data: $data) {
            id
            addresses {
              id
              isBilling
            }
          }
        }
      `,
      {
        where: { id: prevState.addressId },
        data: addressData
      },
      headers
    );
    updateTag("customer");
    return { success: true, error: null, addressId: prevState.addressId };
  } catch (error) {
    return { success: false, error: "Account update failed" };
  }
}

export async function deleteCustomerShippingAddress(addressId: string) {
  try {
    const headers = await getAuthHeaders();

    await openfrontClient.request(
      gql`
        mutation DeleteAddress($where: AddressWhereUniqueInput!) {
          deleteActiveUserAddress(where: $where) {
            id
          }
        }
      `,
      {
        where: { id: addressId }
      },
      headers
    );
    updateTag("customer");
    return { success: true, error: null };
  } catch (error) {
    return { success: false, error: "Account update failed" };
  }
}

/** Customer "Forgot password": always answers the same way, so it does not reveal which emails have accounts. */
export async function requestCustomerPasswordReset(_state: any, formData: FormData) {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  if (!email) return { success: false, error: "Enter your email" };
  try {
    await openfrontClient.request(gql`mutation SendReset($email: String!) { sendUserPasswordResetLink(email: $email) }`, { email });
  } catch (error) {
    console.error("Customer password reset request failed");
    return { success: false, error: "We could not send the email. Try again in a minute." };
  }
  return { success: true, error: null };
}

export async function redeemCustomerPasswordReset(_state: any, formData: FormData) {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const token = String(formData.get("token") || "");
  const password = String(formData.get("password") || "");
  if (password.length < 8) return { success: false, error: "Use at least 8 characters" };
  try {
    const { redeemUserPasswordResetToken } = await openfrontClient.request<any>(
      gql`mutation Redeem($email: String!, $token: String!, $password: String!) { redeemUserPasswordResetToken(email: $email, token: $token, password: $password) { code message } }`,
      { email, token, password }
    );
    if (redeemUserPasswordResetToken?.code) return { success: false, error: "This link has expired or was already used. Ask for a new one." };
  } catch {
    return { success: false, error: "We could not change the password. Try again." };
  }
  return { success: true, error: null };
}
