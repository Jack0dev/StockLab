package com.stocklab.infrastructure.repository;

import com.stocklab.domain.model.SignalOutcome;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface SignalOutcomeRepository extends JpaRepository<SignalOutcome, Long> {
    boolean existsByPredictionId(Long predictionId);
    List<SignalOutcome> findTop50ByOrderByEvaluatedAtDesc();
}
