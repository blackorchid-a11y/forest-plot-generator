# Expected values for test/stats/competing.test.ts, from the cmprsk package.
#   Rscript test/reference/competing.R > test/reference/competing.json
suppressPackageStartupMessages({ library(cmprsk); library(survival); library(jsonlite) })
RNGversion("4.0.0")
num <- function(x) unname(as.numeric(x))

simulate <- function(seed, sizes, hazards, censor, digits, strata = 1) {
  set.seed(seed)
  group <- rep(seq_along(sizes), sizes)
  n <- length(group)
  stratum <- sample(strata, n, replace = TRUE)
  rates <- hazards[group, , drop = FALSE] * (1 + 0.6 * (stratum - 1))
  event <- rexp(n, rowSums(rates))
  cause <- apply(rates, 1, function(r) sample(length(r), 1, prob = r))
  cens <- runif(n, 0, censor)
  time <- pmax(round(pmin(event, cens), digits), 10^-digits)
  start <- ifelse(runif(n) < 0.5, 0, pmin(round(runif(n) * time * 0.8, digits), time - 10^-digits))
  data.frame(time, status = ifelse(event <= cens, cause, 0), group, stratum, start)
}
sets <- list(
  ties = simulate(21, c(70, 65, 60), rbind(c(0.05, 0.03), c(0.03, 0.05), c(0.08, 0.04)), 40, 0, 2),
  fine = simulate(22, c(40, 42), rbind(c(0.4, 0.2, 0.1), c(0.25, 0.3, 0.15)), 6, 3, 2),
  # Everyone in group 2 has an event, so its curves end with nobody left; many ties.
  small = data.frame(time = c(1, 2, 2, 3, 3, 4, 5, 6, 1, 1, 2, 2, 3, 3, 4), status = c(1, 0, 2, 1, 1, 0, 2, 0, 1, 2, 1, 1, 2, 1, 1),
    group = rep(1:2, c(8, 7)), stratum = 1, start = 0)
)

curves <- function(d) lapply(sort(unique(d$group)), function(g) {
  own <- d[d$group == g, ]
  fit <- cuminc(own$time, own$status)
  # Every time a patient left, plus one between two of them.
  at <- sort(unique(c(own$time, 0.5)))
  tp <- timepoints(fit, at)
  causes <- sort(setdiff(unique(own$status), 0))
  # The Aalen-Johansen estimate with late entry, which cmprsk does not have.
  late <- summary(survfit(Surv(start, time, factor(status, 0:max(d$status))) ~ 1, own, id = seq_len(nrow(own))), times = sort(unique(own$time)))
  list(group = g, at = at, causes = causes, est = lapply(seq_along(causes), function(i) num(tp$est[i, ])), var = lapply(seq_along(causes), function(i) num(tp$var[i, ])),
    lateAt = sort(unique(own$time)), late = lapply(causes, function(k) num(late$pstate[, k + 1])))
})

gray <- function(d, strata = FALSE) {
  fit <- if (strata) cuminc(d$time, d$status, d$group, d$stratum) else cuminc(d$time, d$status, d$group)
  apply(fit$Tests, 1, function(r) list(chi2 = r[["stat"]], p = r[["pv"]], df = r[["df"]]), simplify = FALSE) |> unname()
}

dummies <- function(d, ref) { g <- setdiff(sort(unique(d$group)), ref); m <- sapply(g, function(k) as.numeric(d$group == k)); matrix(m, nrow(d)) }
finegray_ratios <- function(d, cause, ref = 1, strata = FALSE) {
  x <- dummies(d, ref)
  if (!strata) {
    fit <- crr(d$time, d$status, x, failcode = cause, gtol = 1e-10, maxiter = 50)
    stopifnot(fit$converged)
    beta <- num(fit$coef); v <- fit$var
  } else {
    # Strata are independent, so scores, information and the middle of the
    # variance add up. crr() evaluates them at given coefficients.
    parts <- function(b) lapply(unique(d$stratum), function(s) { i <- d$stratum == s
      crr(d$time[i], d$status[i], x[i, , drop = FALSE], failcode = cause, init = b, maxiter = 0) })
    beta <- rep(0, ncol(x))
    for (round in 1:30) { p <- parts(beta); beta <- beta + drop(solve(Reduce(`+`, lapply(p, `[[`, "inf")), Reduce(`+`, lapply(p, `[[`, "score")))) }
    p <- parts(beta); info <- Reduce(`+`, lapply(p, `[[`, "inf"))
    middle <- Reduce(`+`, lapply(p, function(f) f$inf %*% f$var %*% t(f$inf)))
    v <- solve(info) %*% middle %*% solve(info)
    # The survival package, which counts a tied event as before the censoring and
    # so weighs tied data a little differently, agrees where times are distinct.
    if (!anyDuplicated(d$time)) {
      d$state <- factor(d$status, 0:max(d$status)); d$s <- d$stratum
      fg <- finegray(Surv(time, state) ~ group + s + strata(stratum), data = d, etype = as.character(cause))
      other <- coxph(Surv(fgstart, fgstop, fgstatus) ~ relevel(factor(group), ref = as.character(ref)) + strata(s), fg, weights = fgwt, ties = "breslow")
      stopifnot(isTRUE(all.equal(num(coef(other)), num(beta), tolerance = 1e-6)))
      message("checked against finegray()")
    }
  }
  se <- num(sqrt(diag(v)))
  list(cause = cause, ref = ref, strata = strata, coef = beta, se = se, p = 2 * pnorm(-abs(beta / se)))
}

result <- lapply(sets, function(d) list(data = as.list(d), curves = curves(d), gray = gray(d)))
for (name in c("ties", "fine")) {
  d <- sets[[name]]
  result[[name]]$grayStrata <- gray(d, TRUE)
  result[[name]]$finegray <- list(finegray_ratios(d, 1), finegray_ratios(d, 2), finegray_ratios(d, 1, 2), finegray_ratios(d, 1, 1, TRUE), finegray_ratios(d, 2, 1, TRUE))
}
result$small$finegray <- list(finegray_ratios(sets$small, 1), finegray_ratios(sets$small, 2))
cat(toJSON(result, auto_unbox = TRUE, digits = I(12), na = "null"))
