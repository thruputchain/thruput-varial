import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { useSelectedChain } from "../useSelectedChain";

const Navigation = () => {
  const chain = useSelectedChain();
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output>{chain}</output>
      <span data-testid="search">{location.search}</span>
      <button onClick={() => navigate("/account/sendPayment")}>Send</button>
      <button onClick={() => navigate("/")}>Return</button>
      <button onClick={() => navigate("/?asset=USDC&issuer=issuer")}>
        Asset
      </button>
      <button onClick={() => navigate("/?chain=thruput")}>Thruput</button>
    </>
  );
};

describe("selected wallet chain", () => {
  beforeEach(() => sessionStorage.clear());

  it("keeps Stellar on bare and asset-specific returns without changing query parameters", () => {
    render(
      <MemoryRouter initialEntries={["/?chain=stellar"]}>
        <Navigation />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText("Send"));
    fireEvent.click(screen.getByText("Return"));
    expect(screen.getByRole("status")).toHaveTextContent("stellar");
    fireEvent.click(screen.getByText("Asset"));
    expect(screen.getByRole("status")).toHaveTextContent("stellar");
    expect(screen.getByTestId("search")).toHaveTextContent(
      "?asset=USDC&issuer=issuer",
    );
    fireEvent.click(screen.getByText("Thruput"));
    fireEvent.click(screen.getByText("Return"));
    expect(screen.getByRole("status")).toHaveTextContent("thruput");
  });

  it("defaults a new session to Thruput", () => {
    render(
      <MemoryRouter>
        <Navigation />
      </MemoryRouter>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("thruput");
  });
});
