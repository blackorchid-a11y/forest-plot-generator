# Expected values for test/stats/survival.test.ts, from the survival package.
#   Rscript test/reference/survival.R > test/reference/survival.json
suppressPackageStartupMessages({ library(survival); library(jsonlite) })
RNGversion("4.0.0")
control <- coxph.control(eps = 1e-11, iter.max = 60)
num <- function(x) unname(as.numeric(x))

# --------------------------------------------------------------------- data
# Whole numbers give many ties. `start` is a late entry for half of the patients.
simulate <- function(seed, sizes, hazards, censor, digits = 0, strata = 1) {
  set.seed(seed)
  group <- rep(seq_along(sizes), sizes)
  n <- length(group)
  stratum <- sample(strata, n, replace = TRUE)
  event <- rexp(n, hazards[group] * (1 + 0.5 * (stratum - 1)))
  cens <- runif(n, 0, censor)
  time <- pmax(round(pmin(event, cens), digits), 10^-digits)
  start <- ifelse(runif(n) < 0.5, 0, pmin(round(runif(n) * time * 0.8, digits), time - 10^-digits))
  data.frame(time, status = as.integer(event <= cens), group, stratum, start)
}
sets <- list(
  two = simulate(11, c(45, 50), c(0.05, 0.09), 45, 0, 3),
  four = simulate(12, c(30, 35, 40, 32), c(0.04, 0.05, 0.08, 0.11), 40, 0, 2),
  fine = simulate(13, c(25, 27, 24), c(0.5, 0.6, 1.1), 6, 3, 2),
  # The survival curve of group 2 is exactly 0.5 between two deaths, and ends at 0.
  half = data.frame(time = c(2, 4, 5, 7, 9, 11, 1, 3, 3, 6, 8, 8), status = c(1, 0, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1),
    group = rep(1:2, each = 6), stratum = 1, start = 0),
  # Flat at exactly 0.5 until the end; no events at all; time 0.
  flat = data.frame(time = c(1, 2, 3, 4, 2, 5, 6, 0, 0, 3, 4), status = c(1, 1, 0, 0, 0, 0, 0, 1, 0, 1, 1),
    group = c(1, 1, 1, 1, 2, 2, 2, 3, 3, 3, 3), stratum = 1, start = 0)
)

# ------------------------------------------------------------ one curve each
curves <- function(d, late = FALSE) lapply(sort(unique(d$group)), function(g) {
  own <- d[d$group == g, ]
  y <- if (late) with(own, Surv(start, time, status)) else with(own, Surv(time, status))
  fit <- survfit(y ~ 1)
  tau <- if (g == 1) 0.7 * max(own$time) else max(own$time)
  ticks <- c(0, 0.31, 1, 2, 3, 5, 10, 20)
  at <- summary(fit, times = ticks, extend = TRUE)
  table <- summary(fit, rmean = tau)$table
  ci <- function(type, level = 0.95) { f <- survfit(y ~ 1, conf.type = type, conf.int = level); list(low = num(f$lower), high = num(f$upper)) }
  medians <- lapply(c("log", "log-log", "plain"), function(type) num(summary(survfit(y ~ 1, conf.type = type))$table[c("median", "0.95LCL", "0.95UCL")]))
  q <- quantile(survfit(y ~ 1, conf.type = "log-log"), c(0.25, 0.75))
  list(group = g, time = num(fit$time), risk = num(fit$n.risk), events = num(fit$n.event), censored = num(fit$n.censor), surv = num(fit$surv),
    se = num(fit$std.err * fit$surv), log = ci("log"), loglog = ci("log-log"), plain = ci("plain"), loglog90 = ci("log-log", 0.9),
    medians = medians, quartiles = list(q = num(q$quantile), low = num(q$lower), high = num(q$upper)),
    ticks = ticks, tickSurv = num(at$surv), tickLow = num(at$lower), tickRisk = num(at$n.risk), tickEvents = cumsum(num(at$n.event)),
    tau = tau, rmst = num(table["rmean"]), rmstSe = num(table["se(rmean)"]))
})
followUp <- function(d) lapply(sort(unique(d$group)), function(g) {
  num(summary(survfit(Surv(time, status == 0) ~ 1, d[d$group == g, ], conf.type = "log-log"))$table[c("median", "0.95LCL", "0.95UCL")])
})

# ------------------------------------------------------------ weighted tests
# survdiff has only the rho family and no late entry, so the general formula is
# written out here and checked against survdiff and the exact Cox score test.
weighted <- function(d, weight, strata = FALSE, late = FALSE, scores = NULL) {
  groups <- sort(unique(d$group)); k <- length(groups)
  u <- rep(0, k); v <- matrix(0, k, k); o <- e <- rep(0, k)
  for (s in if (strata) unique(d$stratum) else 0) {
    x <- if (strata) d[d$stratum == s, ] else d
    entry <- if (late) x$start else rep(-1, nrow(x))
    surv <- 1; other <- 1
    for (t in sort(unique(x$time[x$status == 1]))) {
      risk <- sapply(groups, function(g) sum(x$group == g & x$time >= t & entry < t))
      dead <- sapply(groups, function(g) sum(x$group == g & x$time == t & x$status == 1))
      n <- sum(risk); m <- sum(dead); p <- risk / n
      w <- switch(weight, logrank = 1, gehan = n, tarone = sqrt(n), peto = surv)
      o <- o + w * dead; e <- e + w * m * p
      u <- u + w * (dead - m * p)
      if (n > 1) v <- v + w^2 * m * (n - m) / (n - 1) * (diag(p) - outer(p, p))
      surv <- surv * (1 - m / n)
    }
  }
  if (!is.null(scores)) { stat <- sum(scores * u)^2 / drop(scores %*% v %*% scores); df <- 1 }
  else { stat <- drop(u[-1] %*% solve(v[-1, -1], u[-1])); df <- k - 1 }
  list(chi2 = stat, df = df, p = pchisq(stat, df, lower.tail = FALSE), observed = o, expected = e)
}
same <- function(a, b) stopifnot(isTRUE(all.equal(num(a), num(b), tolerance = 1e-8)))
tests <- function(d) {
  k <- length(unique(d$group))
  for (rho in 0:1) {
    w <- c("logrank", "peto")[rho + 1]
    a <- survdiff(Surv(time, status) ~ group, d, rho = rho); b <- weighted(d, w)
    same(a$chisq, b$chi2); same(a$obs, b$observed); same(a$exp, b$expected)
    if (length(unique(d$stratum)) > 1) {
      a <- survdiff(Surv(time, status) ~ group + strata(stratum), d, rho = rho); b <- weighted(d, w, TRUE)
      same(a$chisq, b$chi2)
    }
  }
  # The score test of the exact Cox model is the log-rank test, with late entry as well.
  if (max(d$time) < 100 && any(d$start > 0)) {
    exact <- coxph(Surv(start, time, status) ~ factor(group), d, ties = "breslow", subset = !duplicated(time))
    same(exact$score, weighted(d[!duplicated(d$time), ], "logrank", late = TRUE)$chi2)
  }
  out <- list()
  for (w in c("logrank", "gehan", "tarone", "peto")) {
    out[[w]] <- list(plain = weighted(d, w), trend = weighted(d, w, scores = 1:k))
    if (length(unique(d$stratum)) > 1) {
      out[[w]]$strata <- weighted(d, w, TRUE); out[[w]]$strataTrend <- weighted(d, w, TRUE, scores = 1:k)
      out[[w]]$late <- weighted(d, w, late = TRUE); out[[w]]$lateStrata <- weighted(d, w, TRUE, TRUE)
    }
  }
  pairs <- combn(k, 2)
  p <- apply(pairs, 2, function(i) pchisq(survdiff(Surv(time, status) ~ group, d[d$group %in% i, ])$chisq, 1, lower.tail = FALSE))
  out$pairs <- list(a = pairs[1, ], b = pairs[2, ], p = p, holm = p.adjust(p, "holm"), bonferroni = p.adjust(p, "bonferroni"))
  out
}

# ---------------------------------------------------------------- Cox models
cox <- function(d) {
  one <- function(formula, ties, ref = 1) {
    d$g <- relevel(factor(d$group), ref = as.character(ref))
    fit <- coxph(formula, d, ties = ties, control = control, x = TRUE)
    s <- summary(fit); z <- cox.zph(fit, "km"); each <- cox.zph(fit, "km", terms = FALSE)
    k <- length(coef(fit))
    list(ref = ref, coef = num(coef(fit)), se = num(s$coefficients[, "se(coef)"]), p = num(s$coefficients[, "Pr(>|z|)"]),
      low = num(s$conf.int[, 3]), high = num(s$conf.int[, 4]), loglik = num(fit$loglik), lr = num(s$logtest[c(1, 3)]), wald = num(fit$wald.test),
      score = num(s$sctest[c(1, 3)]), zph = num(z$table["GLOBAL", ]), zphEach = num(each$table[seq_len(k), 1]))
  }
  out <- list(efron = one(Surv(time, status) ~ g, "efron"), breslow = one(Surv(time, status) ~ g, "breslow"),
    reference = one(Surv(time, status) ~ g, "efron", 2))
  if (length(unique(d$stratum)) > 1) {
    out$strata <- one(Surv(time, status) ~ g + strata(stratum), "efron")
    out$strataBreslow <- one(Surv(time, status) ~ g + strata(stratum), "breslow")
    out$late <- one(Surv(start, time, status) ~ g, "efron")
    out$lateStrata <- one(Surv(start, time, status) ~ g + strata(stratum), "efron")
  }
  out
}

result <- lapply(sets, function(d) list(data = as.list(d), curves = curves(d), followUp = followUp(d)))
for (name in c("two", "four", "fine")) {
  result[[name]]$late <- curves(sets[[name]], TRUE)
  result[[name]]$tests <- tests(sets[[name]])
  result[[name]]$cox <- cox(sets[[name]])
}
result$half$tests <- tests(sets$half)
result$half$cox <- cox(sets$half)
# A group without events: its ratio is infinite, the others' are what is left without it.
none <- sets$four; none$status[none$group == 2] <- 0
rest <- droplevels(none[none$group != 2, ]); rest$g <- factor(rest$group)
fit <- coxph(Surv(time, status) ~ g, rest, control = control)
result$none <- list(coef = num(coef(fit)), se = num(sqrt(diag(vcov(fit)))), logrank = weighted(none, "logrank"))
cat(toJSON(result, auto_unbox = TRUE, digits = I(12), na = "null"))
