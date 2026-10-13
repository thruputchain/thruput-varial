import assert from "node:assert/strict";

export const testExternalSwapApp = async (context, fixture) => {
  const page = await context.newPage();
  const [input, output] = fixture.deployment.tokens;
  await page.goto(
    `${fixture.swapUrl}/pools/${input.address}/${output.address}`,
  );
  const connecting = context.waitForEvent("page");
  await page
    .getByRole("button", { name: "Connect Freighter Thruput", exact: true })
    .click();
  const approval = await connecting;
  await approval.getByRole("button", { name: "Connect", exact: true }).click();
  await page.getByRole("button", { name: "Disconnect", exact: true }).waitFor();
  await page.getByRole("link", { name: "Swap", exact: true }).click();
  await page.getByLabel("YOU PAY", { exact: true }).fill("1");
  let approvals = 0;
  const errors = [];
  const sign = async (popup) => {
    try {
      await popup
        .getByRole("button", { name: "Approve signature", exact: true })
        .click();
      approvals++;
    } catch (error) {
      errors.push(error.message);
    }
  };
  context.on("page", sign);
  try {
    await page.getByRole("button", { name: /^(Swap|Approve & swap)$/ }).click();
    await page
      .getByText("Executed", { exact: true })
      .first()
      .waitFor({ timeout: 90000 });
    assert.equal(
      approvals,
      2,
      `External approval/enqueue and processing: ${errors.join("; ")}`,
    );
    console.log(
      "PASS: existing swap app discovers/connects Freighter and completes allowance/enqueue plus queue processing",
    );
  } finally {
    context.off("page", sign);
    await page.close();
  }
};
